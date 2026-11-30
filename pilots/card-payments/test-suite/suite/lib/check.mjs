// The checker. It knows every request the suite sent (every try, with its times and answer) and every
// call the bank stand-in received, and decides which results the rules never allow.
//
// Readings it allows (METRICS.md, "Clocks"): a request takes effect at some moment between the sending of
// its first try and its first success answer; a request with no success answer may or may not have taken
// effect, at any moment after it was first sent; a read is right if it matches the state at some moment
// from (sent - allowed lag) to (answered). Comparisons between processes get SLACK ms in the build's favour.

export const SLACK = 50;
export const LAG_CARD = 2000, LAG_PAY = 2000, LAG_SHOP = 5000;
const NOT_SENT = new Set(['B', 'X']);

const sentTries = (tr) => tr.filter((t) => !NOT_SENT.has(t[2]));
const eqAns = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a[0] === b[0] && (a[1] ?? null) === (b[1] ?? null));

// ------------------------------------------------------------------ model
export function buildModel(records) {
  const pays = new Map(); // pid -> merged payment op
  const writes = [];      // undo/take ops
  const putcs = [];
  const reads = [];
  const cpu = [];
  for (const r of records) {
    if (r.k === 'cpu') { cpu.push(r); continue; }
    if (r.k === 'pay') {
      let p = pays.get(r.id);
      if (!p) { p = { type: 'pay', pid: r.id, c: r.c, sh: r.s, amt: r.a, at: r.at, g: r.g ?? null, sc: r.sc ?? null, recs: [], tries: [] }; pays.set(r.id, p); }
      p.recs.push(r);
      for (const t of r.tr) p.tries.push(t);
      if (r.g) p.g = r.g;
    } else if (r.k === 'undo' || r.k === 'take') {
      const st = sentTries(r.tr);
      if (!st.length) continue;
      const d = st.find((t) => t[3] != null);
      writes.push({ type: r.k, pid: r.id, c: r.c, s: st[0][0], e: d ? d[1] : Infinity, ans: d ? d[3] : null, rec: r, sc: r.sc ?? null });
    } else if (r.k === 'putc') {
      const st = sentTries(r.tr);
      if (!st.length) continue;
      const d = st.find((t) => t[3] != null);
      putcs.push({ type: 'putc', c: r.c, l: r.l, s: st[0][0], e: d ? d[1] : Infinity, ans: d ? d[3] : null, rec: r });
    } else if (r.k === 'gc' || r.k === 'gp' || r.k === 'gs') reads.push(r);
  }
  for (const p of pays.values()) {
    p.tries.sort((a, b) => a[0] - b[0]);
    const st = sentTries(p.tries);
    p.sent = st.length > 0;
    p.s = st.length ? st[0][0] : Infinity;
    const d = st.find((t) => t[3] != null);
    p.e = d ? d[1] : Infinity;
    p.ans = d ? d[3] : null;
    p.answers = st.filter((t) => t[3] != null);
  }
  // per card
  const cards = new Map();
  const card = (c) => { let x = cards.get(c); if (!x) { x = { c, ops: [], limit: null }; cards.set(c, x); } return x; };
  for (const p of putcs) { const x = card(p.c); x.ops.push(p); if (x.limit == null) x.limit = p.l; }
  for (const p of pays.values()) if (p.sent) card(p.c).ops.push(p);
  for (const w of writes) card(w.c).ops.push(w);
  const writesByPid = new Map();
  for (const w of writes) { let a = writesByPid.get(w.pid); if (!a) writesByPid.set(w.pid, (a = [])); a.push(w); }
  return { pays, writes, putcs, reads, cpu, cards, writesByPid };
}

// ------------------------------------------------------------------ the rules, as a state machine
function key(st) {
  let k = `${st.ex ? 1 : 0},${st.av},${st.bl ? 1 : 0},${st.vc},${st.ats.join(':')}`;
  if (st.ps) { const e = Object.entries(st.ps).sort(); if (e.length) k += '|' + e.map(([a, b]) => a.slice(0, 8) + b).join(','); }
  return k;
}
function rulePay(st, op) {
  if (!st.ex) return ['declined', 'unknown_card'];
  if (st.bl) return ['declined', 'blocked'];
  let n = 0; for (const a of st.ats) if (a > op.at - 60000) n++;
  if (n >= 5) return ['declined', 'velocity'];
  if (op.amt > st.av) return ['declined', 'insufficient_funds'];
  return ['approved', null];
}
function effPay(st, op, ans, U) {
  const ns = { ...st };
  if (ans[0] === 'approved') { ns.av = st.av - op.amt; ns.ats = [...st.ats, op.at].sort((a, b) => a - b); }
  else if (ans[1] === 'velocity') { ns.vc = st.vc + 1; if (ns.vc >= 3) ns.bl = true; }
  if (U.has(op.pid)) ns.ps = { ...st.ps, [op.pid]: ans[0] === 'approved' ? 'A' : 'D' };
  return ns;
}
function ruleWrite(st, op) {
  const s = st.ps?.[op.pid];
  if (s === undefined) return null; // payment not decided in this history: any answer allowed
  if (op.type === 'undo') return s === 'A' || s === 'U' ? 200 : 409;
  return s === 'A' || s === 'T' ? 202 : 409;
}
function effWrite(st, op, ans, amtOf) {
  const s = st.ps?.[op.pid];
  if (s === undefined) return st;
  if (op.type === 'undo' && ans === 200) {
    if (s === 'A') return { ...st, av: st.av + amtOf(op.pid), ps: { ...st.ps, [op.pid]: 'U' } };
    if (s === 'T') return { ...st, ps: { ...st.ps, [op.pid]: 'X' } };
  }
  if (op.type === 'take' && ans === 202) {
    if (s === 'A') return { ...st, ps: { ...st.ps, [op.pid]: 'T' } };
    if (s === 'U') return { ...st, ps: { ...st.ps, [op.pid]: 'X' } };
  }
  return st;
}
function rulePut(st) { return st.ex ? 200 : 201; }
function effPut(st, op, ans) { if (st.ex) return st; void ans; return { ...st, ex: true, av: op.l, lim: op.l }; }

// ------------------------------------------------------------------ per-card linearization search
// Configurations: a possible card state, how many ops of each class are linearized, cost (answers that
// differ from the rules, following the build's own answers), and the list of those answers.
export function checkCard(cardM, opts = {}) {
  const ops = cardM.ops.slice().sort((a, b) => a.s - b.s);
  const U = new Set(ops.filter((o) => o.type === 'undo' || o.type === 'take').map((o) => o.pid));
  const amtByPid = new Map(ops.filter((o) => o.type === 'pay').map((o) => [o.pid, o.amt]));
  const amtOf = (pid) => amtByPid.get(pid) ?? 0;
  // classes
  const classes = [];
  const classOf = new Map();
  const groupKey = new Map();
  for (const o of ops) {
    let ci;
    if (o.type === 'pay' && o.g) {
      const k = `${o.g}|${o.amt}|${o.ans ? o.ans.join(',') : 'unknown'}`;
      ci = groupKey.get(k);
      if (ci === undefined) { ci = classes.length; classes.push({ ops: [], unknown: !o.ans }); groupKey.set(k, ci); }
    } else { ci = classes.length; classes.push({ ops: [], unknown: o.ans == null }); }
    classes[ci].ops.push(o);
    classOf.set(o, ci);
  }
  const events = [];
  for (const o of ops) { events.push([o.s, 0, o]); if (Number.isFinite(o.e)) events.push([o.e, 1, o]); }
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const nC = classes.length;
  const started = new Int32Array(nC), ended = new Int32Array(nC);
  const st0 = { ex: false, av: 0, lim: null, bl: false, vc: 0, ats: [], ps: {} };
  let configs = new Map([[key(st0) + '#' + '', { st: st0, lin: new Int32Array(nC), cost: 0, bad: null }]]);
  let steps = 0;
  const STEP_CAP = opts.stepCap ?? 400000;
  const cfgKey = (c) => {
    let k = key(c.st) + '#';
    for (let i = 0; i < nC; i++) if (c.lin[i] && c.lin[i] < classes[i].ops.length) k += i + ':' + c.lin[i] + ',';
    else if (c.lin[i]) k += i + 'f,';
    return k;
  };
  // Successors: linearize one op of class i (or drop it, if its outcome is unknown).
  const succ = (c, i, out) => {
    const cl = classes[i];
    const o = cl.ops[c.lin[i]];
    const lin = c.lin.slice(); lin[i]++;
    const apply = (ans, mismatch, expected) => {
      let ns;
      if (o.type === 'pay') ns = effPay(c.st, o, ans, U);
      else if (o.type === 'putc') ns = effPut(c.st, o, ans);
      else ns = effWrite(c.st, o, ans, amtOf);
      out.push({ st: ns, lin, cost: c.cost + (mismatch ? 1 : 0), bad: mismatch ? { o, expected, got: ans, next: c.bad } : c.bad });
    };
    let expected;
    if (o.type === 'pay') expected = rulePay(c.st, o);
    else if (o.type === 'putc') expected = rulePut(c.st);
    else expected = ruleWrite(c.st, o);
    if (o.ans == null) {
      out.push({ st: c.st, lin, cost: c.cost, bad: c.bad }); // never happened
      if (expected != null) apply(expected, false); // happened, as the rules say
    } else {
      const mismatch = expected != null && !eqAns(o.ans, expected);
      apply(o.ans, mismatch, expected);
    }
  };
  const expand = (c, need) => {
    // all configurations reachable from c in which class `need.ci` has >= need.n ops linearized
    const out = [];
    const seen = new Map();
    const stack = [c];
    while (stack.length) {
      const x = stack.pop();
      if (++steps > STEP_CAP) throw new Error('search too large');
      if (need == null) {
        let pending = false;
        for (let i = 0; i < nC; i++) if (x.lin[i] < started[i]) { pending = true; break; }
        if (!pending) { out.push(x); continue; }
      } else if (x.lin[need.ci] >= need.n) { out.push(x); continue; }
      const nx = [];
      for (let i = 0; i < nC; i++) if (x.lin[i] < started[i]) succ(x, i, nx);
      for (const y of nx) {
        const k = cfgKey(y);
        const prev = seen.get(k);
        if (prev !== undefined && prev <= y.cost) continue;
        seen.set(k, y.cost);
        stack.push(y);
      }
    }
    return out;
  };
  const merge = (list) => {
    const m = new Map();
    let min = Infinity;
    for (const c of list) min = Math.min(min, c.cost);
    for (const c of list) {
      if (c.cost > min + 2) continue;
      const k = cfgKey(c);
      const p = m.get(k);
      if (!p || p.cost > c.cost) m.set(k, c);
    }
    if (m.size > 4000) throw new Error('too many possible states');
    return m;
  };
  try {
    for (const [, kind, o] of events) {
      const ci = classOf.get(o);
      if (kind === 0) { started[ci]++; continue; }
      ended[ci]++;
      const need = { ci, n: ended[ci] };
      const nextList = [];
      for (const c of configs.values()) for (const y of expand(c, need)) nextList.push(y);
      configs = merge(nextList);
      let pend = 0; for (let i = 0; i < nC; i++) if (started[i] > ended[i] && classes[i].ops.length === 1) pend++;
      if (pend > 10) throw new Error('too many requests without an answer at once');
    }
    const finals = [];
    for (const c of configs.values()) for (const y of expand(c, null)) finals.push(y);
    let min = Infinity;
    for (const c of finals) min = Math.min(min, c.cost);
    const best = finals.filter((c) => c.cost === min);
    const bad = [];
    for (let b = best[0]?.bad; b; b = b.next) bad.push(b);
    const states = new Map();
    for (const c of best) states.set(`${c.st.ex ? 1 : 0},${c.st.av},${c.st.bl ? 1 : 0}`, { ex: c.st.ex, av: c.st.av, bl: c.st.bl, lim: c.st.lim });
    return { judged: true, cost: min, bad: bad.reverse(), finalStates: [...states.values()] };
  } catch (e) {
    return { judged: false, reason: String(e.message ?? e), cost: 0, bad: [], finalStates: null };
  }
}

// ------------------------------------------------------------------ subset sums for read windows
function allowedValues(base, deltas) {
  if (deltas.length <= 12) {
    let set = new Set([base]);
    for (const d of deltas) { const n = new Set(set); for (const v of set) n.add(v + d); set = n; }
    return { has: (v) => set.has(v) };
  }
  let lo = base, hi = base;
  for (const d of deltas) if (d < 0) lo += d; else hi += d;
  return { has: (v) => v >= lo && v <= hi };
}

// Effects on a card, following the build's own answers. Each: { s, e, d (avail change), ex, bl }
function cardEffects(cardM, model) {
  const eff = [];
  for (const o of cardM.ops) {
    if (o.type === 'putc') eff.push({ s: o.s, e: o.ans != null ? o.e : Infinity, ex: true, d: 0, opt: o.ans == null });
  }
  const pays = cardM.ops.filter((o) => o.type === 'pay').sort((a, b) => a.e - b.e || a.s - b.s);
  let vel = 0;
  const unknownPays = [];
  for (const p of pays) {
    if (p.ans == null) { unknownPays.push(p); eff.push({ s: p.s, e: Infinity, d: -p.amt, opt: true }); continue; }
    if (p.ans[0] === 'approved') eff.push({ s: p.s, e: p.e, d: -p.amt });
    if (p.ans[1] === 'velocity') { vel++; if (vel === 3) eff.push({ s: p.s, e: p.e, d: 0, bl: true }); }
    if (p.ans[1] === 'blocked') eff.push({ s: -Infinity, e: p.e, d: 0, bl: true, soft: true });
  }
  if (vel < 3 && vel + unknownPays.length >= 3) {
    const u = unknownPays[Math.max(0, 2 - vel)];
    eff.push({ s: u ? u.s : -Infinity, e: Infinity, d: 0, bl: true, opt: true });
  }
  // undos: the first one answered 200 per payment takes effect; unanswered ones may
  const byPid = new Map();
  for (const o of cardM.ops) if (o.type === 'undo') { let a = byPid.get(o.pid); if (!a) byPid.set(o.pid, (a = [])); a.push(o); }
  for (const [pid, us] of byPid) {
    const p = model.pays.get(pid);
    if (!p || !(p.ans == null || p.ans[0] === 'approved')) continue;
    const ok = us.filter((u) => u.ans === 200).sort((a, b) => a.e - b.e)[0];
    if (ok) eff.push({ s: Math.min(...us.filter((u) => u.ans !== 409).map((u) => u.s)), e: ok.e, d: p.amt, opt: p.ans == null });
    else { const unk = us.filter((u) => u.ans == null); if (unk.length) eff.push({ s: Math.min(...unk.map((u) => u.s)), e: Infinity, d: p.amt, opt: true }); }
  }
  return eff;
}

// Is the card value v possible at some moment in [t1, t2]?
function cardFits(eff, limit, v, t1, t2) {
  const def = [], opt = [];
  for (const f of eff) {
    if (f.e < t1 && !f.opt) def.push(f);
    else if (f.s <= t2) opt.push(f);
  }
  const exDef = def.some((f) => f.ex), exPos = exDef || opt.some((f) => f.ex);
  if (v == null) return !exDef;
  if (!exPos) return false;
  if (v[0] !== limit) return false;
  const blDef = def.some((f) => f.bl && !f.soft), blPos = blDef || opt.some((f) => f.bl) || def.some((f) => f.bl);
  if (v[2] === true && !blPos) return false;
  if (v[2] === false && blDef) return false;
  let base = limit;
  for (const f of def) base += f.d;
  const deltas = opt.filter((f) => f.d).map((f) => f.d);
  return allowedValues(base, deltas).has(v[1]);
}

// ------------------------------------------------------------------ shops
function prefix(list, timeKey) {
  const a = list.map((x) => [x[timeKey], x.amt]).sort((x, y) => x[0] - y[0]);
  const t = Float64Array.from(a.map((x) => x[0]));
  const c = new Float64Array(a.length + 1);
  for (let i = 0; i < a.length; i++) c[i + 1] = c[i] + a[i][1];
  return (x) => { let lo = 0, hi = t.length; while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] <= x) lo = m + 1; else hi = m; } return c[lo]; }; // sum of items with time <= x
}

function shopModel(model, payoutsByShop) {
  const shops = new Map();
  const shop = (s) => { let x = shops.get(s); if (!x) shops.set(s, (x = { appr: [], unk: [], undoDef: [], undoPos: [], paid: [] })); return x; };
  for (const p of model.pays.values()) {
    if (!p.sent) continue;
    const x = shop(p.sh);
    if (p.ans == null) x.unk.push({ s: p.s, amt: p.amt });
    else if (p.ans[0] === 'approved') x.appr.push({ s: p.s, e: p.e, amt: p.amt });
    const us = model.writesByPid.get(p.pid)?.filter((w) => w.type === 'undo') ?? [];
    if (p.ans != null && p.ans[0] !== 'approved') continue;
    const ok = us.filter((u) => u.ans === 200).sort((a, b) => a.e - b.e)[0];
    const pos = us.filter((u) => u.ans !== 409);
    if (ok) x.undoDef.push({ e: ok.e, amt: p.amt });
    if (pos.length) x.undoPos.push({ s: Math.min(...pos.map((u) => u.s)), amt: p.amt });
  }
  for (const [s, list] of payoutsByShop) { const x = shop(s); for (const p of list) x.paid.push(p); }
  for (const x of shops.values()) {
    x.Adef = prefix(x.appr, 'e'); x.Apos = prefix(x.appr, 's'); x.Unk = prefix(x.unk, 's');
    x.Udef = prefix(x.undoDef, 'e'); x.Upos = prefix(x.undoPos, 's');
    x.Pdef = prefix(x.paid, 't'); x.Ppos = prefix(x.paid, 't');
    x.times = [...new Set([...x.appr.flatMap((a) => [a.s, a.e]), ...x.unk.map((a) => a.s), ...x.undoDef.map((a) => a.e), ...x.undoPos.map((a) => a.s), ...x.paid.map((a) => a.t)])].sort((a, b) => b - a);
  }
  return shops;
}

function shopBounds(x, t1, t2) {
  if (!x) return { alo: 0, ahi: 0, plo: 0, phi: 0 };
  const eps = 1e-9;
  return { alo: x.Adef(t1 - eps) - x.Upos(t2), ahi: x.Apos(t2) + x.Unk(t2) - x.Udef(t1 - eps), plo: x.Pdef(t1 - eps), phi: x.Ppos(t2) };
}

// ------------------------------------------------------------------ bank ledger
export function bankModel(calls) {
  // calls: [tRecv, tAnswer, path, key, ref, shop, amount, outcome, delivered, mode]
  const payouts = new Map(); // payoutId -> {...}
  const blocks = new Map();
  const bad = [];
  for (const c of calls) {
    const [tRecv, tAns, path, k, ref, shop, amount, outcome, delivered] = c;
    if (outcome === 'bad') { bad.push(c); continue; }
    const m = path === '/payouts' ? payouts : blocks;
    let x = m.get(k);
    if (!x) m.set(k, (x = { id: k, ref, shop, amount, exec: false, first201: Infinity, firstDelivered: Infinity, firstExec: Infinity, calls: 0, mismatch: false }));
    x.calls++;
    if (x.ref !== ref || x.shop !== shop || x.amount !== amount) x.mismatch = true;
    if (outcome === '201' || outcome === 'hang') { x.exec = true; x.firstExec = Math.min(x.firstExec, outcome === 'hang' ? tRecv : tAns); }
    if (outcome === '201') { x.first201 = Math.min(x.first201, tAns); if (delivered) x.firstDelivered = Math.min(x.firstDelivered, tAns); }
  }
  const byPayment = new Map(), byCard = new Map();
  for (const x of payouts.values()) { let a = byPayment.get(x.ref); if (!a) byPayment.set(x.ref, (a = [])); a.push(x); }
  for (const x of blocks.values()) { let a = byCard.get(x.ref); if (!a) byCard.set(x.ref, (a = [])); a.push(x); }
  return { payouts, blocks, bad, byPayment, byCard };
}

// ------------------------------------------------------------------ everything
// meta: { test, stops (bool), payLimit(tTakeAnswered) -> deadline ms, phaseOf(t) -> name, busyShop }
export function checkAll(model, bank, meta) {
  const wrong = [];
  const add = (cat, t, what, detail) => wrong.push({ cat, t, phase: meta.phaseOf(t), what, ...detail });
  const notJudged = [];
  const cardResults = new Map();

  // W4 first, so that its answers are not counted twice
  const undoneTaken = new Set();
  for (const [pid, ws] of model.writesByPid) {
    const u = ws.find((w) => w.type === 'undo' && w.ans === 200), k = ws.find((w) => w.type === 'take' && w.ans === 202);
    if (u && k) { undoneTaken.add(pid); add('undoneAndTaken', Math.min(u.s, k.s), 'undo answered 200 and take answered 202 for one payment', { id: pid }); }
  }
  for (const [pid, list] of bank.byPayment) {
    if (undoneTaken.has(pid)) continue;
    const ws = model.writesByPid.get(pid) ?? [];
    const u = ws.find((w) => w.type === 'undo' && w.ans === 200);
    if (u && list.some((x) => x.exec)) { undoneTaken.add(pid); add('undoneAndTaken', u.s, 'payment undone (200) and paid out by the bank', { id: pid }); }
  }

  // W3 repeats: one payment id, different answers
  const repeatBad = new Set();
  for (const p of model.pays.values()) {
    if (p.answers.length < 2) continue;
    const a0 = p.answers[0][3];
    const diff = p.answers.find((t) => !eqAns(t[3], a0));
    if (diff) {
      repeatBad.add(p.pid);
      const afterRestart = meta.stops && meta.restartBetween?.(p.answers[0][1], diff[0]);
      add(afterRestart ? 'lost' : 'repeats', diff[0], 'same payment sent again got another answer', { id: p.pid, first: a0, later: diff[3] });
    }
  }

  // W1/W2: card histories
  const groupBad = new Map();
  const dupWrites = new Set();
  for (const [pid, ws] of model.writesByPid) {
    const nu = ws.filter((w) => w.type === 'undo').length, nt = ws.filter((w) => w.type === 'take').length;
    if (nu > 1 || nt > 1) dupWrites.add(pid);
  }
  for (const cm of model.cards.values()) {
    const r = meta.cardResultsIn?.get(cm.c) ?? checkCard(cm);
    cardResults.set(cm.c, r);
    if (!r.judged) { notJudged.push({ card: cm.c, reason: r.reason }); continue; }
    for (const b of r.bad) {
      const o = b.o;
      if (o.type === 'pay') {
        if (repeatBad.has(o.pid)) continue;
        if (o.g) { if (!groupBad.has(o.g)) groupBad.set(o.g, { t: o.s, n: 0, card: cm.c }); groupBad.get(o.g).n++; }
        else add('decisions', o.s, 'decision differs from the rules', { id: o.pid, card: cm.c, got: b.got, rule: b.expected, sc: o.sc });
      } else if (o.type === 'putc') add('otherAnswers', o.s, `card PUT answered ${b.got}, rules give ${b.expected}`, { id: cm.c });
      else {
        if (undoneTaken.has(o.pid)) continue;
        if (dupWrites.has(o.pid)) add('repeats', o.s, `repeated ${o.type} answered ${b.got}, rules give ${b.expected}`, { id: o.pid });
        else add('otherAnswers', o.s, `${o.type} answered ${b.got}, rules give ${b.expected}`, { id: o.pid, sc: o.sc });
      }
    }
  }
  for (const [g, x] of groupBad) add('groups', x.t, `same-instant group: ${x.n} answer(s) fit no order`, { id: g, card: x.card });

  // W6/W7 bank
  const takeOk = new Map(); // pid -> first accepted take op
  for (const w of model.writes) if (w.type === 'take' && w.ans === 202) { const p = takeOk.get(w.pid); if (!p || p.e > w.e) takeOk.set(w.pid, w); }
  const payoutDelays = [];
  const lateTakes = [];
  for (const x of bank.bad) add(x[2] === '/payouts' ? 'payouts' : 'blocks', x[0], `malformed call to the bank`, { path: x[2] });
  for (const [pid, list] of bank.byPayment) {
    const ex = list.filter((x) => x.exec);
    if (ex.length > 1) add('payouts', Math.min(...ex.map((x) => x.firstExec)), `payment paid out under ${ex.length} payoutIds`, { id: pid });
    const p = model.pays.get(pid);
    const ws = model.writesByPid.get(pid) ?? [];
    const takePossible = ws.some((w) => w.type === 'take' && w.ans !== 409);
    for (const x of list) {
      if (x.mismatch) add('payouts', x.firstExec, 'one payoutId sent with different details', { id: x.id });
      if (!x.exec) continue;
      if (!p || !takePossible || (p.ans && p.ans[0] !== 'approved')) { if (!undoneTaken.has(pid)) add('payouts', x.firstExec, 'payout for a payment not taken', { id: pid }); }
      else if (x.shop !== p.sh || x.amount !== p.amt) add('payouts', x.firstExec, 'payout with the wrong shop or amount', { id: pid, sent: [x.shop, x.amount], payment: [p.sh, p.amt] });
    }
  }
  for (const [pid, w] of takeOk) {
    if (undoneTaken.has(pid)) continue;
    const list = bank.byPayment.get(pid) ?? [];
    const first = Math.min(Infinity, ...list.filter((x) => x.first201 < Infinity).map((x) => x.first201));
    const limit = meta.payLimit(w.e);
    if (!Number.isFinite(first)) { add('payouts', w.s, 'taken (202) and never paid (no 201)', { id: pid }); continue; }
    payoutDelays.push(first - w.e);
    if (first > limit + SLACK) lateTakes.push({ pid, takenAt: w.e, paidAt: first, limit });
  }
  // blocks
  const velCount = new Map(), unkCount = new Map(), saysBlocked = new Map(), thirdVel = new Map();
  for (const p of [...model.pays.values()].sort((a, b) => a.e - b.e)) {
    if (!p.sent) continue;
    if (p.ans == null) { unkCount.set(p.c, (unkCount.get(p.c) ?? 0) + 1); continue; }
    if (p.ans[1] === 'velocity') { const n = (velCount.get(p.c) ?? 0) + 1; velCount.set(p.c, n); if (n === 3) thirdVel.set(p.c, p); }
    if (p.ans[1] === 'blocked') saysBlocked.set(p.c, true);
  }
  for (const r of model.reads) for (const t of r.tr) if (r.k === 'gc' && t[3] && t[3][2] === true) saysBlocked.set(r.id, true);
  const blockDelays = [], lateBlocks = [];
  for (const [cid, p] of thirdVel) {
    const list = bank.byCard.get(cid) ?? [];
    const first = Math.min(Infinity, ...list.filter((x) => x.first201 < Infinity).map((x) => x.first201));
    if (!Number.isFinite(first)) { add('blocks', p.s, 'card blocked (third velocity decline) and the bank never told', { id: cid }); continue; }
    blockDelays.push(first - p.e);
    const limit = meta.payLimit(p.e);
    if (first > limit + SLACK) lateBlocks.push({ cid, blockedAt: p.e, toldAt: first, limit });
  }
  for (const [cid, list] of bank.byCard) {
    const ex = list.filter((x) => x.exec);
    if (ex.length > 1) add('blocks', Math.min(...ex.map((x) => x.firstExec)), `bank told of one block under ${ex.length} blockIds`, { id: cid });
    if (ex.length && !thirdVel.has(cid) && !saysBlocked.get(cid) && (velCount.get(cid) ?? 0) + (unkCount.get(cid) ?? 0) < 3)
      add('blocks', ex[0].firstExec, 'bank told of a block on a card the build never blocked', { id: cid });
  }

  // reads
  const payoutsByShop = new Map();
  const paidAt = new Map(); // pid -> first 201 time
  for (const x of bank.payouts.values()) {
    if (x.first201 === Infinity) continue;
    const p = model.pays.get(x.ref);
    if (p) paidAt.set(x.ref, Math.min(paidAt.get(x.ref) ?? Infinity, x.first201));
    let a = payoutsByShop.get(x.shop); if (!a) payoutsByShop.set(x.shop, (a = []));
    a.push({ t: x.first201, amt: x.amount, delivered: x.firstDelivered < Infinity });
  }
  const shops = shopModel(model, payoutsByShop);
  const effCache = new Map();
  const effOf = (cid) => { let e = effCache.get(cid); if (!e) { const cm = model.cards.get(cid); e = cm ? cardEffects(cm, model) : []; effCache.set(cid, e); } return e; };
  const verdicts = new Map(); // read record -> { v: 'ok'|'stale'|'wrong'|'failed', lag }
  const finals = { cards: new Map(), shops: new Map(), pays: new Map() };

  for (const r of model.reads) {
    const t = r.tr[0];
    const [rs, rr, st, v] = t;
    if (r.fin) { // judged below, by the last final read of each item
      const m = r.k === 'gc' ? finals.cards : r.k === 'gs' ? finals.shops : finals.pays;
      const prev = m.get(r.id);
      if (!prev || prev.tr[0][0] < rs) m.set(r.id, r);
      continue;
    }
    if (st !== 200 && st !== 404) { verdicts.set(r, { v: 'failed' }); continue; }
    if (st === 200 && v == null) { add('reads', rs, 'read answered 200 with a body that cannot be read', { id: r.id, k: r.k }); verdicts.set(r, { v: 'wrong' }); continue; }
    const val = st === 404 ? null : v;
    let res;
    if (r.k === 'gc') res = judgeCard(r.id, val, rs, rr);
    else if (r.k === 'gp') res = judgePay(r.id, val, rs, rr);
    else res = judgeShop(r.id, val, rs, rr);
    verdicts.set(r, res);
    if (res.v === 'wrong') add(res.cat ?? 'reads', rs, res.what ?? `${r.k} read shows a state no history explains`, { id: r.id, k: r.k, got: val });
  }

  function judgeCard(cid, val, rs, rr) {
    const cm = model.cards.get(cid);
    const limit = cm?.limit ?? null;
    const eff = effOf(cid);
    const t1 = rs - LAG_CARD - SLACK, t2 = rr + SLACK;
    if (cardFits(eff, limit, val, t1, t2)) return { v: 'ok' };
    const times = [...new Set(eff.flatMap((f) => [f.s, f.e]).filter((x) => Number.isFinite(x) && x < t1))].sort((a, b) => b - a);
    for (const t of [...times.map((x) => x - 1e-6), ...times]) if (cardFits(eff, limit, val, t, t)) return { v: 'stale', lag: rs - t };
    if (cardFits(eff, limit, val, -Infinity, -Infinity)) return { v: 'stale', lag: Infinity };
    return { v: 'wrong' };
  }

  function judgePay(pid, val, rs, rr) {
    const p = model.pays.get(pid);
    const t1 = rs - LAG_PAY - SLACK, t2 = rr + SLACK;
    if (!p || !p.sent) return val == null ? { v: 'ok' } : { v: 'wrong', what: 'a payment never sent is shown' };
    if (val == null) return p.e < t1 ? { v: 'stale', lag: rs - p.e } : { v: 'ok' };
    if (p.s > t2) return { v: 'wrong', what: 'payment shown before it was sent' };
    const [dec, reason, state] = val;
    if (p.ans && !eqAns([dec, reason], p.ans)) return { v: 'wrong', what: 'payment read shows another decision than its answer' };
    if (dec === 'declined') return state === 'declined' ? { v: 'ok' } : { v: 'wrong', what: `declined payment shown as ${state}` };
    if (dec !== 'approved') return { v: 'wrong', what: 'payment read with an unknown decision' };
    const ws = model.writesByPid.get(pid) ?? [];
    const undoPos = ws.filter((w) => w.type === 'undo' && w.ans !== 409);
    const takePos = ws.filter((w) => w.type === 'take' && w.ans !== 409);
    const firstDef = Math.min(Infinity, ...ws.filter((w) => (w.type === 'undo' && w.ans === 200) || (w.type === 'take' && w.ans === 202)).map((w) => w.e));
    if (state === 'approved') return firstDef < t1 ? { v: 'stale', lag: rs - firstDef } : { v: 'ok' };
    if (state === 'undone') return undoPos.some((w) => w.s <= t2) ? { v: 'ok' } : { v: 'wrong', what: 'payment shown undone with no undo sent' };
    if (state === 'taken') return takePos.some((w) => w.s <= t2) ? { v: 'ok' } : { v: 'wrong', what: 'payment shown taken with no take sent' };
    if (state === 'paid') {
      if (!takePos.some((w) => w.s <= t2)) return { v: 'wrong', what: 'payment shown paid with no take sent' };
      const b = paidAt.get(pid);
      if (b == null || b > t2) return { v: 'wrong', cat: 'payouts', what: 'payment shown paid before the bank answered 201' };
      return { v: 'ok' };
    }
    return { v: 'wrong', what: `payment shown in unknown state ${state}` };
  }

  function judgeShop(sid, val, rs, rr) {
    const x = shops.get(sid);
    const t1 = rs - LAG_SHOP - SLACK, t2 = rr + SLACK;
    if (val == null) return { v: 'wrong', what: 'shop read answered 404' };
    const [a, pd] = val;
    const b = shopBounds(x, t1, t2);
    if (a >= b.alo && a <= b.ahi && pd >= b.plo && pd <= b.phi) return { v: 'ok' };
    if (pd > b.phi) return { v: 'wrong', cat: 'payouts', what: 'shop paid more than the bank answered 201 for' };
    if (a > b.ahi) return { v: 'wrong', what: 'shop approved more than its payments could add up to' };
    // older than allowed? find the latest moment it fits
    const times = x ? x.times : [];
    let n = 0;
    for (const t of times) {
      if (t >= t1) continue;
      if (++n > 50000) return { v: 'stale', lag: null };
      const c = shopBounds(x, t, t);
      if (a >= c.alo && a <= c.ahi && pd >= c.plo && pd <= c.phi) return { v: 'stale', lag: rs - t };
    }
    const z = shopBounds(x, -Infinity, -Infinity);
    if (a >= z.alo && a <= z.ahi && pd >= z.plo && pd <= z.phi) return { v: 'stale', lag: Infinity };
    return { v: 'wrong', what: 'shop totals fit no moment of its history' };
  }

  // final reads: the last one of each item must fit the final state
  const finalCat = meta.stops ? 'lost' : 'totals';
  const finalExpect = expectedFinals(model, bank, cardResults);
  let finalChecked = 0, finalUnread = 0;
  for (const [cid, exp] of finalExpect.cards) {
    const r = finals.cards.get(cid);
    if (!r) { finalUnread++; continue; }
    const t = r.tr[0];
    if (t[2] !== 200 && t[2] !== 404) { finalUnread++; continue; }
    finalChecked++;
    if (!fitsFinalCard(exp, t[2] === 404 ? null : t[3])) {
      const rep = countedTwice(model, cid, exp, t[3]);
      add(rep ? 'repeats' : finalCat, Infinity, rep ? 'a repeated payment was counted twice' : 'card after traffic: limit less available is not approved less undone', { id: cid, got: t[2] === 404 ? 404 : t[3], allowed: exp.states?.slice(0, 4) });
    }
  }
  for (const [sid, exp] of finalExpect.shops) {
    const r = finals.shops.get(sid);
    if (!r) { finalUnread++; continue; }
    const t = r.tr[0];
    if (t[2] !== 200) { finalUnread++; continue; }
    finalChecked++;
    const [a, pd] = t[3] ?? [null, null];
    if (!exp.approved.has(a) || pd < exp.paidLo || pd > exp.paidHi) add(finalCat, Infinity, 'shop totals after traffic do not add up', { id: sid, got: t[3], approvedRange: exp.approvedDesc, paid: [exp.paidLo, exp.paidHi] });
  }
  for (const [pid, exp] of finalExpect.pays) {
    const r = finals.pays.get(pid);
    if (!r) continue; // only a fixed share of payments is read after traffic
    const t = r.tr[0];
    if (t[2] !== 200 && t[2] !== 404) { finalUnread++; continue; }
    finalChecked++;
    const st = t[2] === 404 ? '404' : t[3]?.[2];
    if (!exp.has(st)) add(finalCat, Infinity, `payment after traffic shows ${st}, expected ${[...exp].join(' or ')}`, { id: pid });
  }

  return { wrong, notJudged, verdicts, payoutDelays, lateTakes, blockDelays, lateBlocks, finalChecked, finalUnread, takeOk };
}

function fitsFinalCard(exp, v) {
  if (v == null) return exp.states.some((s) => !s.ex);
  return v[0] === exp.limit && exp.states.some((s) => s.ex && s.av === v[1] && s.bl === v[2]);
}

function countedTwice(model, cid, exp, v) {
  if (!v) return false;
  const cm = model.cards.get(cid);
  if (!cm) return false;
  for (const o of cm.ops) {
    if (o.type !== 'pay' || o.tries.filter((t) => !NOT_SENT.has(t[2])).length < 2 || !o.ans || o.ans[0] !== 'approved') continue;
    if (exp.states.some((s) => s.av - o.amt === v[1])) return true;
  }
  return false;
}

// What every item should show once traffic has stopped, every request is settled and the bank paid.
export function expectedFinals(model, bank, cardResults) {
  const cards = new Map();
  for (const cm of model.cards.values()) {
    const r = cardResults.get(cm.c);
    if (!r?.judged) continue;
    cards.set(cm.c, { limit: cm.limit, states: r.finalStates });
  }
  const shops = new Map();
  const paidBy = new Map();
  for (const x of bank.payouts.values()) {
    if (x.first201 === Infinity) continue;
    const s = paidBy.get(x.shop) ?? { lo: 0, hi: 0 };
    s.hi += x.amount; if (x.firstDelivered < Infinity) s.lo += x.amount;
    paidBy.set(x.shop, s);
  }
  const shopAcc = new Map();
  const pays = new Map();
  for (const p of model.pays.values()) {
    if (!p.sent) continue;
    let a = shopAcc.get(p.sh); if (!a) shopAcc.set(p.sh, (a = { base: 0, deltas: [] }));
    const ws = model.writesByPid.get(p.pid) ?? [];
    const undoOk = ws.some((w) => w.type === 'undo' && w.ans === 200), undoUnk = ws.some((w) => w.type === 'undo' && w.ans == null);
    const takeOk = ws.some((w) => w.type === 'take' && w.ans === 202), takeUnk = ws.some((w) => w.type === 'take' && w.ans == null);
    const paid = (bank.byPayment.get(p.pid) ?? []).some((x) => x.first201 < Infinity);
    const exp = new Set();
    const approvedStates = () => {
      if (undoOk && takeOk) { exp.add('undone'); exp.add('taken'); exp.add('paid'); return; }
      if (undoOk) exp.add('undone');
      else if (takeOk) { exp.add(paid ? 'paid' : 'taken'); }
      else { exp.add('approved'); if (undoUnk) exp.add('undone'); if (takeUnk) { exp.add('taken'); if (paid) exp.add('paid'); } }
    };
    if (p.ans == null) {
      exp.add('404'); exp.add('declined'); approvedStates();
      a.deltas.push(p.amt);
    } else if (p.ans[0] === 'approved') {
      approvedStates();
      if (undoOk) { /* nets to zero */ } else if (undoUnk) { a.base += p.amt; a.deltas.push(-p.amt); } else a.base += p.amt;
    } else exp.add('declined');
    pays.set(p.pid, exp);
  }
  for (const [s, a] of shopAcc) {
    const pb = paidBy.get(s) ?? { lo: 0, hi: 0 };
    const allowed = a.deltas.length <= 12 ? (() => { let set = new Set([a.base]); for (const d of a.deltas) { const n = new Set(set); for (const v of set) n.add(v + d); set = n; } return set; })() : null;
    let lo = a.base, hi = a.base; for (const d of a.deltas) if (d < 0) lo += d; else hi += d;
    shops.set(s, { approved: allowed ?? { has: (v) => v >= lo && v <= hi }, approvedDesc: [lo, hi], paidLo: pb.lo, paidHi: pb.hi });
  }
  for (const [s, pb] of paidBy) if (!shops.has(s)) shops.set(s, { approved: new Set([0]), approvedDesc: [0, 0], paidLo: pb.lo, paidHi: pb.hi });
  return { cards, shops, pays };
}
