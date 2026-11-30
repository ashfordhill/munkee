// Speed figures per phase (a ladder step, a bank phase, a stop window...), from the records.
import { summarize, round } from './util.mjs';

export const LIMIT_DECISION = 100, LIMIT_OTHER = 200;
const NOT_SENT = new Set(['B', 'X']);

// Latency of a logical request: from its first try's sending to its first success answer, or Infinity.
export function latency(rec, def) {
  const first = rec.tr[0];
  if (!first || NOT_SENT.has(first[2])) return Infinity;
  const d = rec.tr.find((t) => t[3] != null && def(t));
  return d ? d[1] - first[0] : Infinity;
}
const isDefPay = (t) => t[2] === 200;
const isDefWrite = (t) => t[2] === 200 || t[2] === 202 || t[2] === 409;

// Statistics of the requests planned in [t0, t1).
export function phaseStats(records, verdicts, t0, t1, opts = {}) {
  const dec = [], other = [], look = [];
  let decN = 0, decAnswered = 0, decRefused = 0, decNotSent = 0, decFirstFailed = 0;
  let othN = 0, othRefused = 0;
  let lookN = 0, lookOk = 0, lookStale = 0, lookWrong = 0, lookFailed = 0, lookRefused = 0;
  let busyN = 0, busyFresh = 0;
  const busyLags = [];
  for (const r of records) {
    if (r.pt == null || r.pt < t0 || r.pt >= t1 || r.fin || r.ld) continue;
    if (r.sc && r.k !== 'gc' && r.k !== 'gp' && r.k !== 'gs') continue; // scenarios and misuse chains: judged, not timed
    if (r.k === 'pay') {
      if (r.rep) continue;
      decN++;
      const L = latency(r, isDefPay);
      dec.push(L);
      if (Number.isFinite(L)) decAnswered++;
      const f = r.tr[0];
      if (NOT_SENT.has(f[2])) decNotSent++;
      else if (f[2] === 503) decRefused++;
      if (f[3] == null) decFirstFailed++;
    } else if (r.k === 'undo' || r.k === 'take') {
      othN++;
      other.push(latency(r, isDefWrite));
      if (r.tr[0][2] === 503) othRefused++;
    } else if (r.k === 'gc' || r.k === 'gp' || r.k === 'gs') {
      if (r.sc) continue;
      const t = r.tr[0];
      const v = verdicts.get(r);
      const L = t[2] === 200 || t[2] === 404 ? t[1] - t[0] : Infinity;
      lookN++;
      look.push(L);
      if (t[2] === 503) lookRefused++;
      if (!v || v.v === 'failed') lookFailed++;
      else if (v.v === 'wrong') lookWrong++;
      else if (v.v === 'stale') lookStale++;
      else if (L <= LIMIT_OTHER) lookOk++;
      if (r.busy) {
        busyN++;
        if (v && v.v === 'ok') busyFresh++;
        if (v && (v.v === 'ok' || v.v === 'stale')) busyLags.push(v.v === 'ok' ? 0 : v.lag ?? Infinity);
      }
    }
  }
  const dur = (t1 - t0) / 1000;
  const share = (a, b) => (b ? round(a / b, 4) : null);
  const inTime = (arr, lim) => arr.filter((x) => x <= lim).length;
  const d = summarize(dec), o = summarize(other), l = summarize(look);
  const out = {
    seconds: round(dur, 1),
    decisions: {
      planned: decN, rateAsked: opts.payRate ?? round(decN / dur, 1), rateAchieved: round(decAnswered / dur, 1),
      inTimeShare: share(inTime(dec, LIMIT_DECISION), decN), errorShare: share(decFirstFailed, decN),
      refusedShare: share(decRefused, decN), notSentShare: share(decNotSent, decN), lateShare: share(decN - inTime(dec, LIMIT_DECISION) - decRefused - decNotSent, decN),
      p50: d.p50, p95: d.p95, p99: d.p99,
    },
    takesAndUndos: { n: othN, inTimeShare: share(inTime(other, LIMIT_OTHER), othN), refusedShare: share(othRefused, othN), p50: o.p50, p95: o.p95, p99: o.p99 },
    lookups: {
      n: lookN, rateAchieved: round((lookN - lookFailed) / dur, 1), inTimeAndFreshShare: share(lookOk, lookN), staleShare: share(lookStale, lookN),
      failedShare: share(lookFailed, lookN), refusedShare: share(lookRefused, lookN), wrong: lookWrong, p50: l.p50, p95: l.p95, p99: l.p99,
    },
  };
  if (busyN) {
    const s = Float64Array.from(busyLags).sort();
    out.busyShopReads = { n: busyN, freshShare: share(busyFresh, busyN), lagP99Ms: s.length ? (Number.isFinite(s[Math.ceil(0.99 * s.length) - 1]) ? round(s[Math.ceil(0.99 * s.length) - 1], 0) : null) : null };
  }
  out.notInTimeShare = { decisions: share(decN - inTime(dec, LIMIT_DECISION), decN), takesAndUndos: share(othN - inTime(other, LIMIT_OTHER), othN), lookups: share(lookN - lookOk, lookN) };
  return out;
}

export function held(st, wrongInPhase, opts = {}) {
  const why = [];
  if (wrongInPhase > 0) why.push(`${wrongInPhase} wrong result(s)`);
  if ((st.decisions.inTimeShare ?? 0) < 0.99) why.push(`decisions in time ${st.decisions.inTimeShare}`);
  if (st.takesAndUndos.n && (st.takesAndUndos.inTimeShare ?? 0) < 0.99) why.push(`takes/undos in time ${st.takesAndUndos.inTimeShare}`);
  if (st.lookups.n && (st.lookups.inTimeAndFreshShare ?? 0) < 0.99) why.push(`lookups in time and fresh ${st.lookups.inTimeAndFreshShare}`);
  if (opts.busy && st.busyShopReads && (st.busyShopReads.freshShare ?? 0) < 0.99) why.push(`busy shop totals fresh ${st.busyShopReads.freshShare}`);
  return { held: why.length === 0, why };
}

// Generator and bank health over [t0, t1): were they the limit?
export function generatorHealth(records, cpuRecs, bankCalls, bankCpu, t0, t1) {
  const lags = [];
  for (const r of records) {
    if (r.pt == null || r.pt < t0 || r.pt >= t1 || r.sc || r.rep || r.fin || r.ld) continue;
    if (r.k !== 'pay' && r.k !== 'gc' && r.k !== 'gp' && r.k !== 'gs') continue;
    const f = r.tr[0];
    if (!f || f[2] === 'B') continue;
    lags.push(f[0] - r.pt);
  }
  const lag = summarize(lags);
  let cpuMax = 0, elMax = 0;
  for (const c of cpuRecs) {
    const xs = c.s.filter((x) => x[0] >= t0 + 1000 && x[0] <= t1);
    if (!xs.length) continue;
    const mean = xs.reduce((a, x) => a + x[1], 0) / xs.length;
    cpuMax = Math.max(cpuMax, mean);
    for (const x of xs) elMax = Math.max(elMax, x[2]);
  }
  const bankDelays = [];
  for (const c of bankCalls) if (c[0] >= t0 && c[0] < t1 && c[9] === 'ok' && c[1] != null) bankDelays.push(c[1] - c[0]);
  const bd = summarize(bankDelays);
  const bc = bankCpu.filter((x) => x[0] >= t0 + 1000 && x[0] <= t1);
  const bankCpuMean = bc.length ? bc.reduce((a, x) => a + x[1], 0) / bc.length : 0;
  const bankEl = bc.reduce((a, x) => Math.max(a, x[2]), 0);
  const ok = (lag.p99 == null || lag.p99 <= 25) && cpuMax <= 0.85 && (bd.p99 == null || bd.p99 <= 25) && bankCpuMean <= 0.85;
  return {
    ok, sendLagMs: { p50: lag.p50, p99: lag.p99 }, workerCpuMaxShare: round(cpuMax, 3), workerEventLoopP99MaxMs: round(elMax, 1),
    bankAnswerMs: { p50: bd.p50, p99: bd.p99, n: bd.n }, bankCpuShare: round(bankCpuMean, 3), bankEventLoopP99MaxMs: round(bankEl, 1),
  };
}
