// A load-generator worker (a child process). It owns the cards with index % W == w and the lookups
// with index % W == w, sends them at their planned times (open loop), records every try, and writes
// its records to a file when asked.
import fs from 'node:fs';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { Client, DEF, readAns } from './client.mjs';
import { Plan, perm, cardId, cardLimit, N_TRAFFIC_CARDS } from './plan.mjs';
import { now, delay } from './util.mjs';
import { runScenarios } from './scenarios.mjs';

const W = Number(process.env.W), w = Number(process.env.WI);
let client = new Client(Number(process.env.TARGET_PORT));

let records = [];
let cpuSamples = [];
const busy = new Map(); // cardId -> unresolved card-changing requests
const byK = new Map(); // payment plan index -> record (for probes)
let unresolved = 0;

const send = (m) => process.send(m);
const elDelay = monitorEventLoopDelay({ resolution: 5 }); elDelay.enable();
let lastCpu = process.cpuUsage(), lastT = now();
setInterval(() => {
  const c = process.cpuUsage(), t = now();
  cpuSamples.push([t, (c.user - lastCpu.user + c.system - lastCpu.system) / 1000 / (t - lastT), elDelay.percentile(99) / 1e6]);
  elDelay.reset(); lastCpu = c; lastT = t;
}, 1000).unref();

function markBusy(cid, d) { const v = (busy.get(cid) ?? 0) + d; if (v <= 0) busy.delete(cid); else busy.set(cid, v); }

// A recorded logical request. Card-changing ones keep their card busy until answered.
export async function logical(rec, method, path, body, def, cardChanging) {
  records.push(rec);
  unresolved++;
  if (cardChanging) markBusy(rec.c, 1);
  const ans = await client.exec(rec, method, path, body, def);
  unresolved--;
  if (cardChanging) markBusy(rec.c, -1);
  return ans;
}

export async function read(kind, id, pt, extra = {}) {
  const path = kind === 'gc' ? `/cards/${id}` : kind === 'gp' ? `/payments/${id}` : `/shops/${id}`;
  const tr = await client.once('GET', path);
  if (typeof tr[2] === 'number') tr[3] = readAns(kind, tr[2], tr[3]); else tr[3] = null;
  const rec = { k: kind, id, pt, tr: [tr], ...extra };
  records.push(rec);
  return rec;
}

export const api = {
  pay: (p) => logical({ k: 'pay', id: p.pid, c: p.cid, s: p.sid, a: p.amt, at: p.at, pt: p.pt ?? now(), g: p.g, rep: p.rep, sc: p.sc, tr: [] },
    'PUT', `/payments/${p.pid}`, { cardId: p.cid, shopId: p.sid, amount: p.amt, at: p.at }, DEF.pay, true),
  undo: (pid, cid, extra = {}) => logical({ k: 'undo', id: pid, c: cid, pt: now(), tr: [], ...extra }, 'POST', `/payments/${pid}/undo`, undefined, DEF.undo, true),
  take: (pid, cid, extra = {}) => logical({ k: 'take', id: pid, c: cid, pt: now(), tr: [], ...extra }, 'POST', `/payments/${pid}/take`, undefined, DEF.take, false),
  putCard: (cid, limit, extra = {}) => logical({ k: 'putc', id: cid, c: cid, l: limit, pt: now(), tr: [], ...extra }, 'PUT', `/cards/${cid}`, { limit }, DEF.putc, true),
  read,
  busy: (cid) => busy.has(cid),
};

// ---------------------------------------------------------------- traffic
let traffic = null;

function heapPush(h, e) { h.push(e); let i = h.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (h[p].t <= h[i].t) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } }
function heapPop(h) { const top = h[0], last = h.pop(); if (h.length) { h[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && h[l].t < h[m].t) m = l; if (r < h.length && h[r].t < h[m].t) m = r; if (m === i) break; [h[m], h[i]] = [h[i], h[m]]; i = m; } } return top; }

function startTraffic(msg) {
  const plan = new Plan(msg.test, msg.segments, msg.opts);
  const P = perm();
  const T0 = msg.T0, atBase = msg.atBase;
  const tr = { plan, T0, atBase, end: plan.dur, stopped: false, heap: [], k: 0, j: w, b: w, m: w, timer: null };
  traffic = tr;

  const sendPayment = (p) => {
    const at = atBase + p.atOff;
    if (busy.has(p.cid)) { const t = now(); const rec = { k: 'pay', id: p.pid, c: p.cid, s: p.sid, a: p.amt, at, pt: T0 + p.t, tr: [[t, t, 'B', null]] }; records.push(rec); byK.set(p.k, rec); return; }
    const pr = api.pay({ pid: p.pid, cid: p.cid, sid: p.sid, amt: p.amt, at, pt: T0 + p.t });
    byK.set(p.k, records[records.length - 1]);
    pr.then((ans) => {
      if (!ans || ans[0] !== 'approved' || !p.follow || p.followT >= tr.end) return;
      const t = Math.max(p.followT, now() - T0);
      if (t >= tr.end || tr.stopped) return;
      heapPush(tr.heap, { t, fn: () => (p.follow === 'take' ? api.take(p.pid, p.cid, { pt: T0 + p.followT }) : api.undo(p.pid, p.cid, { pt: T0 + p.followT })) });
    });
    if (p.repeatT != null && p.repeatT < tr.end) {
      heapPush(tr.heap, { t: p.repeatT, fn: () => api.pay({ pid: p.pid, cid: p.cid, sid: p.sid, amt: p.amt, at, pt: T0 + p.repeatT, rep: 1 }) });
    }
  };

  const runChain = async (c) => {
    for (let i = 0; i < c.pids.length; i++) {
      if (tr.stopped) return;
      await api.pay({ pid: c.pids[i], cid: c.cid, sid: c.sid, amt: 100, at: atBase + c.t + i, pt: T0 + c.t, sc: 'misuse' });
    }
  };

  const tick = () => {
    tr.timer = null;
    if (tr.stopped) return;
    const t = now() - T0;
    let next = Infinity;
    // payments of my cards
    while (tr.k < plan.nPay) {
      const pt = plan.payTime(tr.k);
      if (pt > t) { next = Math.min(next, pt); break; }
      if (P[tr.k % N_TRAFFIC_CARDS] % W === w) sendPayment(plan.pay(tr.k));
      tr.k++;
    }
    while (tr.j < plan.nLook) {
      const lt = plan.lookTime(tr.j);
      if (lt > t) { next = Math.min(next, lt); break; }
      const L = plan.look(tr.j, lt);
      read(L.kind === 'card' ? 'gc' : L.kind === 'pay' ? 'gp' : 'gs', L.id, T0 + lt, L.never ? { nv: 1 } : {});
      tr.j += W;
    }
    while (tr.b < plan.nBusy) {
      const bt = plan.busyTime(tr.b);
      if (bt > t) { next = Math.min(next, bt); break; }
      read('gs', msg.busyShop, T0 + bt, { busy: 1 });
      tr.b += W;
    }
    while (tr.m < plan.nMisuse) {
      const c = plan.misuseChain(tr.m);
      if (c.t > t) { next = Math.min(next, c.t); break; }
      runChain(c);
      tr.m += W;
    }
    while (tr.heap.length && tr.heap[0].t <= t) heapPop(tr.heap).fn();
    if (tr.heap.length) next = Math.min(next, tr.heap[0].t);
    if (t >= tr.end) return; // the plan is over; retries of unanswered requests go on by themselves
    next = Math.min(next, t + 20, tr.end);
    // Wake with a timer, never by spinning: requests due within the next millisecond wait for it
    // (their send lag, sent minus planned, is recorded and checked in every phase).
    const d = next - (now() - T0);
    tr.timer = setTimeout(tick, Math.max(1, Math.floor(d)));
  };
  const d0 = T0 - now();
  tr.timer = setTimeout(tick, Math.max(1, Math.floor(d0)));
}

function stopTraffic() {
  if (!traffic) return;
  traffic.stopped = true;
  if (traffic.timer) clearTimeout(traffic.timer);
}

// Re-send payments planned in [from, to) (ms from T0), every `stride`-th, that were sent at least once.
function probe(from, to, stride) {
  if (!traffic) return 0;
  const { plan, atBase, T0 } = traffic;
  let n = 0;
  for (let k = Math.max(0, plan.payIndexAt(from)); k <= plan.payIndexAt(to); k++) {
    if (k % stride) continue;
    const rec = byK.get(k);
    if (!rec || rec.tr[0][2] === 'B') continue;
    const p = plan.pay(k);
    api.pay({ pid: p.pid, cid: p.cid, sid: p.sid, amt: p.amt, at: atBase + p.atOff, pt: now(), rep: 2 });
    n++;
  }
  void T0;
  return n;
}

// ---------------------------------------------------------------- loading and final reads
async function pool(items, conc, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: conc }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); } }));
}

async function load(msg) {
  const mine = [];
  for (let i = w; i < msg.n; i += W) mine.push(i);
  let bad = 0;
  await pool(mine, msg.conc, async (i) => {
    const ans = await api.putCard(cardId(i), cardLimit(i), { ld: 1 });
    if (ans !== 201) bad++;
  });
  return { n: mine.length, bad };
}

async function finalReads(list, conc) {
  const out = [];
  await pool(list, conc, async (x) => {
    const rec = await read(x.kind, x.id, now(), { fin: 1 });
    const t = rec.tr[0];
    out.push([x.kind, x.id, t[0], t[1], t[2], t[3]]);
  });
  return out;
}

function flush(file) {
  const fd = fs.openSync(file, 'w');
  let buf = [];
  for (const r of records) { buf.push(JSON.stringify(r)); if (buf.length >= 5000) { fs.writeSync(fd, buf.join('\n') + '\n'); buf = []; } }
  buf.push(JSON.stringify({ k: 'cpu', w, s: cpuSamples, capHits: client.capHits }));
  fs.writeSync(fd, buf.join('\n') + '\n');
  fs.closeSync(fd);
  const n = records.length;
  records = []; cpuSamples = []; byK.clear(); client.capHits = 0;
  return n;
}

process.on('message', async (msg) => {
  try {
    switch (msg.cmd) {
      case 'reset': client.giveUp = false; busy.clear(); traffic = null; send({ id: msg.id, ok: true }); break;
      case 'load': send({ id: msg.id, ok: true, res: await load(msg) }); break;
      case 'traffic': startTraffic(msg); send({ id: msg.id, ok: true }); break;
      case 'stop': stopTraffic(); send({ id: msg.id, ok: true }); break;
      case 'unresolved': send({ id: msg.id, ok: true, res: { unresolved, inflight: client.inflight } }); break;
      case 'giveup': client.giveUp = true; send({ id: msg.id, ok: true }); break;
      case 'probe': send({ id: msg.id, ok: true, res: probe(msg.from, msg.to, msg.stride) }); break;
      case 'reads': send({ id: msg.id, ok: true, res: await finalReads(msg.list, msg.conc) }); break;
      case 'scenarios': send({ id: msg.id, ok: true, res: await runScenarios(api, msg) }); break;
      case 'target': client = new Client(msg.port); send({ id: msg.id, ok: true }); break;
      case 'drop': records = []; cpuSamples = []; byK.clear(); busy.clear(); unresolved = 0; send({ id: msg.id, ok: true }); break;
      case 'stepStats': {
        let n = 0, ok = 0;
        for (const r of records) {
          if (r.k !== 'pay' || r.rep || r.sc || r.pt < msg.t0 || r.pt >= msg.t1) continue;
          n++;
          const f = r.tr[0];
          if (f && f[2] !== 'B' && f[2] !== 'X') { const d = r.tr.find((t) => t[3] != null); if (d && d[1] - f[0] <= 100) ok++; }
        }
        send({ id: msg.id, ok: true, res: { n, ok } });
        break;
      }
      case 'flush': send({ id: msg.id, ok: true, res: flush(msg.file) }); break;
      case 'exit': process.exit(0);
    }
  } catch (e) {
    send({ id: msg.id, ok: false, err: String(e?.stack ?? e) });
  }
});
void delay;
send({ ready: true });
