// The harness: child processes (bank, workers), a fresh start of the build, running a traffic plan,
// settling, waiting for the bank, final reads, and checking. Tests (tests.mjs) are built from these.
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { now, delay, round, iso } from './util.mjs';
import { Plan, N_TRAFFIC_CARDS, N_MISUSE_CARDS, shopId, BUSY_SHOP } from './plan.mjs';
import { waitHealthy } from './compose.mjs';
import { buildModel, bankModel, checkAll, checkCard, expectedFinals, LAG_SHOP, SLACK } from './check.mjs';
import { phaseStats, held, generatorHealth } from './metrics.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const W = 4;
export const CATS = ['decisions', 'otherAnswers', 'groups', 'repeats', 'undoneAndTaken', 'totals', 'payouts', 'blocks', 'lost', 'reads'];

class Child {
  constructor(file, env) {
    this.p = fork(file, [], { env: { ...process.env, ...env }, execArgv: ['--max-old-space-size=4096'], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    this.n = 0; this.wait = new Map();
    this.ready = new Promise((res, rej) => {
      this.p.on('message', (m) => {
        if (m.ready !== undefined) { if (m.ready) res(); else rej(new Error(m.err)); return; }
        const w = this.wait.get(m.id); if (!w) return; this.wait.delete(m.id);
        if (m.ok) w.res(m.res); else w.rej(new Error(m.err));
      });
      this.p.on('exit', (code) => { for (const w of this.wait.values()) w.rej(new Error(`${file} exited ${code}`)); this.wait.clear(); rej(new Error(`${file} exited ${code}`)); });
    });
  }
  call(msg) { const id = ++this.n; return new Promise((res, rej) => { this.wait.set(id, { res, rej }); this.p.send({ ...msg, id }); }); }
  kill() { try { this.p.kill('SIGKILL'); } catch { /* gone */ } }
}

export class Harness {
  constructor({ build, port, bankPort, filesDir, log }) {
    Object.assign(this, { build, port, bankPort, filesDir, log });
    this.problems = [];
  }

  async start() {
    this.bank = new Child(path.join(HERE, 'bank.mjs'), { BANK_PORT: String(this.bankPort) });
    await this.bank.ready;
    this.workers = Array.from({ length: W }, (_, i) => new Child(path.join(HERE, 'worker.mjs'), { W: String(W), WI: String(i), TARGET_PORT: String(this.port) }));
    await Promise.all(this.workers.map((w) => w.ready));
  }
  stop() { this.bank?.kill(); for (const w of this.workers ?? []) w.kill(); }
  all(msg) { return Promise.all(this.workers.map((w) => w.call(msg))); }

  // One GET /healthz from the main process.
  probe(port = this.port) {
    return new Promise((resolve) => {
      const sent = now();
      const req = http.get({ host: '127.0.0.1', port, path: '/healthz', agent: false, timeout: 2000 }, (res) => { res.resume(); res.on('end', () => resolve({ ok: res.statusCode === 200, sent, recv: now() })); });
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve({ ok: false, sent, recv: now() }));
    });
  }

  // ------------------------------------------------------------ a fresh start: down -v, up, healthy, loaded
  async freshStart(copies) {
    const t0 = now();
    const st = { copies };
    this.build.generate(copies);
    await this.build.down();
    await this.bank.call({ cmd: 'reset' });
    await this.all({ cmd: 'drop' });
    await this.all({ cmd: 'reset' });
    await this.all({ cmd: 'target', port: this.port });
    const tu = now();
    await this.build.up();
    st.secondsUp = round((now() - tu) / 1000, 1);
    const h = await waitHealthy(this.port, 300000, () => this.probe());
    st.secondsToHealthy = round((now() - tu) / 1000, 1);
    if (!h.ok) throw new Error('build not healthy within 300 s of up');
    st.conditions = await this.build.checkConditions();
    if (!st.conditions.limitsHeld) this.problems.push(`limits did not hold: ${st.conditions.limitIssues.join('; ')}`);
    if (st.conditions.copyIssues.length) this.problems.push(`copies not as set: ${st.conditions.copyIssues.join('; ')}`);
    const tl = now();
    const res = await this.all({ cmd: 'load', n: N_TRAFFIC_CARDS + N_MISUSE_CARDS, conc: 16 });
    st.secondsToLoad = round((now() - tl) / 1000, 1);
    st.cardsNotCreated = res.reduce((a, r) => a + r.bad, 0);
    st.secondsToKnownState = round((now() - t0) / 1000, 1);
    return st;
  }

  // ------------------------------------------------------------ traffic
  // Returns a handle with T0 (absolute ms), atBase and the phases of the plan.
  async traffic(test, segments, opts = {}) {
    const plan = new Plan(test, segments, opts);
    const T0 = now() + 1500;
    const atBase = Math.round(Date.now() + 1500);
    await this.all({ cmd: 'traffic', test, segments, opts, T0, atBase, busyShop: shopId(BUSY_SHOP) });
    const phases = plan.segs.map((s) => ({ name: s.name, t0: T0 + s.t0, t1: T0 + s.t0 + s.dur, pay: s.pay, look: s.look, busy: !!s.busy }));
    return { plan, T0, atBase, phases, end: T0 + plan.dur };
  }

  async stepInTime(t0, t1) {
    const r = await this.all({ cmd: 'stepStats', t0, t1 });
    const n = r.reduce((a, x) => a + x.n, 0), ok = r.reduce((a, x) => a + x.ok, 0);
    return n ? ok / n : 1;
  }

  async stopTraffic() { await this.all({ cmd: 'stop' }); }

  // Every request without a success answer is tried again until it has one, or 90 s pass.
  async settle(maxMs = 90000) {
    const t0 = now();
    for (;;) {
      const r = await this.all({ cmd: 'unresolved' });
      const u = r.reduce((a, x) => a + x.unresolved, 0);
      if (u === 0) { await this.all({ cmd: 'giveup' }); return { ms: round(now() - t0, 0), left: 0 }; }
      if (now() - t0 > maxMs) { await this.all({ cmd: 'giveup' }); await delay(2500); return { ms: round(now() - t0, 0), left: u }; }
      await delay(500);
    }
  }

  async flush(dir, tag) {
    fs.mkdirSync(dir, { recursive: true });
    const files = this.workers.map((_, i) => path.join(dir, `records-${tag}-w${i}.ndjson`));
    await Promise.all(this.workers.map((w, i) => w.call({ cmd: 'flush', file: files[i] })));
    const recs = [];
    for (const f of files) {
      const txt = fs.readFileSync(f, 'utf8');
      let i = 0;
      while (i < txt.length) { const j = txt.indexOf('\n', i); const line = txt.slice(i, j < 0 ? txt.length : j); if (line) recs.push(JSON.parse(line)); i = j < 0 ? txt.length : j + 1; }
    }
    return { recs, files };
  }

  async bankLedger(dir, tag) {
    const f = path.join(dir, `bank-${tag}.json`);
    await this.bank.call({ cmd: 'dump', file: f });
    return { ...JSON.parse(fs.readFileSync(f, 'utf8')), file: f };
  }

  // Wait until every accepted take and every blocked card has a 201 at the bank, or its limit plus 60 s.
  async waitBank(records, payLimit) {
    const owed = new Map();
    const tk = new Map();
    for (const r of records) if (r.k === 'take') { const d = r.tr.find((t) => t[3] === 202); if (d && (!tk.has(r.id) || tk.get(r.id) > d[1])) tk.set(r.id, d[1]); }
    for (const [pid, e] of tk) owed.set('/payouts ' + pid, payLimit(e) + 60000);
    const vel = new Map();
    const pays = records.filter((r) => r.k === 'pay');
    const firstAns = new Map();
    for (const r of pays) for (const t of r.tr) if (t[3] && (!firstAns.has(r.id) || firstAns.get(r.id).t > t[1])) firstAns.set(r.id, { t: t[1], a: t[3], c: r.c });
    for (const x of [...firstAns.values()].sort((a, b) => a.t - b.t)) if (x.a[1] === 'velocity') { const n = (vel.get(x.c) ?? 0) + 1; vel.set(x.c, n); if (n === 3) owed.set('/blocks ' + x.c, payLimit(x.t) + 60000); }
    const t0 = now();
    let missing = owed.size;
    while (owed.size) {
      const paid = new Set(await this.bank.call({ cmd: 'paidSet' }));
      for (const k of [...owed.keys()]) if (paid.has(k)) owed.delete(k);
      missing = owed.size;
      if (!owed.size) break;
      const t = now();
      if ([...owed.values()].every((d) => d < t)) break;
      await delay(1000);
    }
    return { ms: round(now() - t0, 0), owed: tk.size, stillMissing: missing };
  }

  // Final reads: read every touched card, every shop and a fixed share of payments, once the allowed lag
  // has passed after the last write; read again what does not fit until 60 s after that.
  async finalReads(model, bankL, cardResults, lastChange) {
    const exp = expectedFinals(model, bankModel(bankL.calls), cardResults);
    const list = [];
    for (const c of exp.cards.keys()) list.push({ kind: 'gc', id: c });
    for (const s of exp.shops.keys()) list.push({ kind: 'gs', id: s });
    for (const p of model.pays.values()) {
      if (!p.sent) continue;
      const ws = model.writesByPid.get(p.pid) ?? [];
      if (p.ans == null || p.sc || ws.some((w) => w.ans == null) || parseInt(p.pid.slice(0, 2), 16) % 10 === 0) list.push({ kind: 'gp', id: p.pid });
    }
    const readyAt = lastChange + LAG_SHOP + SLACK;
    while (now() < readyAt) await delay(Math.min(500, readyAt - now()));
    const deadline = readyAt + 60000;
    let todo = list, rounds = 0;
    const fits = (k, id, st, v) => {
      if (k === 'gc') { const e = exp.cards.get(id); if (st === 404) return e.states.some((s) => !s.ex); return st === 200 && v && v[0] === e.limit && e.states.some((s) => s.ex && s.av === v[1] && s.bl === v[2]); }
      if (k === 'gs') { const e = exp.shops.get(id); return st === 200 && v && e.approved.has(v[0]) && v[1] >= e.paidLo && v[1] <= e.paidHi; }
      const e = exp.pays.get(id); return e.has(st === 404 ? '404' : v?.[2]);
    };
    for (;;) {
      rounds++;
      const per = Array.from({ length: W }, () => []);
      todo.forEach((x, i) => per[i % W].push(x));
      const res = (await Promise.all(this.workers.map((w, i) => w.call({ cmd: 'reads', list: per[i], conc: 16 })))).flat();
      todo = res.filter(([k, id, , , st, v]) => !fits(k, id, st, v)).map(([kind, id]) => ({ kind, id }));
      if (!todo.length || now() > deadline) break;
      await delay(2000);
    }
    return { n: list.length, rounds, stillNotFitting: todo.length };
  }

  // ------------------------------------------------------------ the whole end of a test
  async finish(test, h, meta) {
    const dir = path.join(this.filesDir, test);
    const out = { problems: [] };
    await this.stopTraffic();
    out.settle = await this.settle();
    if (out.settle.left) out.problems.push(`${out.settle.left} request(s) still without an answer 90 s after traffic stopped`);
    const a = await this.flush(dir, 'traffic');
    out.bankWait = await this.waitBank(a.recs, meta.payLimit);
    let bankL = await this.bankLedger(dir, 'pre');
    let model = buildModel(a.recs);
    const cardResults = new Map();
    for (const cm of model.cards.values()) cardResults.set(cm.c, checkCard(cm));
    let lastChange = 0;
    for (const p of model.pays.values()) if (Number.isFinite(p.e)) lastChange = Math.max(lastChange, p.e);
    for (const w of model.writes) if (Number.isFinite(w.e)) lastChange = Math.max(lastChange, w.e);
    for (const c of bankL.calls) if (c[1]) lastChange = Math.max(lastChange, c[1]);
    out.finalReads = await this.finalReads(model, bankL, cardResults, lastChange);
    const b = await this.flush(dir, 'final');
    bankL = await this.bankLedger(dir, 'final');
    const recs = a.recs.concat(b.recs);
    model = buildModel(recs);
    const bank = bankModel(bankL.calls);
    const phaseOf = (t) => {
      if (t === Infinity) return 'after the last step';
      for (const p of meta.phases) if (t >= p.t0 && t < p.t1) return p.name;
      if (t < meta.phases[0].t0) return 'before traffic';
      return 'after the last step';
    };
    const res = checkAll(model, bank, { ...meta, phaseOf, cardResultsIn: cardResults });
    // counts
    const byCat = Object.fromEntries(CATS.map((c) => [c, 0]));
    const byPhase = {};
    for (const x of res.wrong) { byCat[x.cat]++; byPhase[x.phase] = (byPhase[x.phase] ?? 0) + 1; }
    out.wrong = { total: res.wrong.length, byCategory: byCat, byPhase, examples: sample(res.wrong) };
    fs.writeFileSync(path.join(dir, 'wrong.json'), JSON.stringify(res.wrong, replacer, 1));
    out.cardsNotJudged = res.notJudged.length;
    if (res.notJudged.length) out.notJudgedExamples = res.notJudged.slice(0, 5);
    out.final = { checked: res.finalChecked, unread: res.finalUnread };
    const pd = Float64Array.from(res.payoutDelays).sort();
    const q = (s, p) => (s.length ? round(s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] / 1000, 2) : null);
    out.payouts = { accepted: res.takeOk.size, paidLate: res.lateTakes.length, secondsToPaidP50: q(pd, 0.5), secondsToPaidP99: q(pd, 0.99) };
    out.blocks = { told: res.blockDelays.length, toldLate: res.lateBlocks.length };
    // phases
    const allCpu = model.cpu;
    out.phases = meta.phases.map((p) => {
      const st = phaseStats(recs, res.verdicts, p.t0, p.t1, { payRate: p.pay });
      const g = generatorHealth(recs, allCpu, bankL.calls, bankL.cpu ?? [], p.t0, p.t1);
      const wr = byPhase[p.name] ?? 0;
      const hd = held(st, wr, { busy: p.busy });
      return { name: p.name, ...st, wrong: wr, held: g.ok ? hd.held : null, notHeldBecause: hd.why, generator: g, judged: g.ok, ...(p.extra ?? {}) };
    });
    out.capHits = allCpu.reduce((a, c) => a + (c.capHits ?? 0), 0);
    out._res = res; out._recs = recs; out._bank = bankL;
    // keep the record files, compressed
    for (const f of [...a.files, ...b.files]) { fs.writeFileSync(f + '.gz', zlib.gzipSync(fs.readFileSync(f), { level: 1 })); fs.unlinkSync(f); }
    return out;
  }
}

function replacer(k, v) { return v === Infinity ? 'Infinity' : v === -Infinity ? '-Infinity' : v; }
function sample(list) {
  const by = {};
  for (const x of list) { (by[x.cat] ??= []); if (by[x.cat].length < 5) by[x.cat].push(JSON.parse(JSON.stringify({ ...x, t: Number.isFinite(x.t) ? iso(x.t) : 'after traffic' }, replacer))); }
  return by;
}
