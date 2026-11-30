// The tests. Each starts from a fresh build, runs a fixed plan, and returns its figures and wrong results.
import { now, delay, round } from './util.mjs';
import { cpuNs, waitHealthy } from './compose.mjs';

export const STEP = 30000;
const LADDER = [100, 200, 400, 800, 1600];
const LOOKUPS = [1000, 2000, 4000, 8000];
const until = async (t) => { while (now() < t) await delay(Math.min(1000, Math.max(1, t - now()))); };
const normalLimit = (e) => e + 10000;

function ladderSegments(busy) { return LADDER.map((r) => ({ name: `${r}/s`, dur: STEP, pay: r, look: 1000, busy })); }

// Run a plan to its end; for ladders, stop after a step where under 80% of decisions were in time.
async function runPlan(H, test, segs, { ladder = false, onPhase } = {}) {
  const h = await H.traffic(test, segs);
  let stoppedAfter = null;
  for (let i = 0; i < h.phases.length; i++) {
    const p = h.phases[i];
    if (onPhase) onPhase(p, i, h);
    await until(p.t1);
    if (ladder && i < h.phases.length - 1) {
      await until(p.t1 + 2500);
      const share = await H.stepInTime(p.t0, p.t1);
      if (share < 0.8) { stoppedAfter = p.name; await H.stopTraffic(); break; }
    }
  }
  return { h, stoppedAfter };
}

function ladderReport(out, stoppedAfter, h) {
  const steps = out.phases.map((p, i) => {
    const notRun = stoppedAfter != null && h.phases.findIndex((x) => x.name === stoppedAfter) < i;
    return {
      rateAsked: p.decisions.rateAsked, rateAchieved: notRun ? null : p.decisions.rateAchieved, errorShare: notRun ? null : p.decisions.errorShare,
      p50: notRun ? null : p.decisions.p50, p95: notRun ? null : p.decisions.p95, p99: notRun ? null : p.decisions.p99,
      inTimeShare: notRun ? null : p.decisions.inTimeShare, wrong: notRun ? null : p.wrong,
      held: notRun ? false : p.held, judged: notRun ? true : p.judged, notRun,
      notHeldBecause: notRun ? [`not run: stopped after ${stoppedAfter}`] : p.held === null ? ['not judged: generator or bank was the limit'] : p.notHeldBecause,
      lookups: notRun ? null : { inTimeAndFreshShare: p.lookups.inTimeAndFreshShare, p99: p.lookups.p99 },
      busyShopReads: notRun ? null : p.busyShopReads ?? undefined,
    };
  });
  let highest = 0, limitedBy = null;
  for (const s of steps) { if (s.held === true) highest = s.rateAsked; else { limitedBy = s.held === null ? 'not judged (generator)' : 'not held'; break; } }
  return { highestHeld: highest, firstFailure: limitedBy, wrongAfterLastStep: out.wrong.byPhase['after the last step'] ?? 0, steps };
}

export function makeTests() {
  const T = [];

  T.push({ name: 'functional', copies: 2, estMs: 150000, async run(H) {
    const segs = [{ name: 'functional', dur: 75000, pay: 100, look: 1000 }];
    const h = await H.traffic('functional', segs);
    await until(h.T0 + 2000);
    const scen = H.workers[0].call({ cmd: 'scenarios', atBase: h.atBase + 2000 });
    await until(h.end);
    const counts = await scen;
    const tEnd = now();
    if (tEnd > h.end) h.phases[0].t1 = tEnd + 1;
    const out = await H.finish('functional', h, { test: 'functional', phases: h.phases, payLimit: normalLimit });
    out.scenarios = counts;
    return out;
  } });

  T.push({ name: 'usual', copies: 2, estMs: 400000, async run(H) {
    const segs = [{ name: 'warm-up', dur: 30000, pay: 100, look: 1000 }, { name: 'usual', dur: 300000, pay: 100, look: 1000 }];
    let cpu0 = null, cpu1 = null, cs = null;
    const h = await H.traffic('usual', segs);
    await until(h.phases[1].t0);
    cs = (await H.build.containers()).filter((c) => c.running);
    cpu0 = await Promise.all(cs.map((c) => cpuNs(c.id)));
    const tc0 = now();
    await until(h.phases[1].t1);
    cpu1 = await Promise.all(cs.map((c) => cpuNs(c.id)));
    const tc1 = now();
    const out = await H.finish('usual', h, { test: 'usual', phases: h.phases, payLimit: normalLimit });
    const per = cs.map((c, i) => ({ container: c.name, cpuSeconds: cpu0[i].cpu != null && cpu1[i].cpu != null ? round((cpu1[i].cpu - cpu0[i].cpu) / 1e9, 2) : null, memoryBytesAtEnd: cpu1[i].mem }));
    const total = per.reduce((a, x) => a + (x.cpuSeconds ?? 0), 0);
    const ph = out.phases.find((p) => p.name === 'usual');
    const decided = Math.round(ph.decisions.rateAchieved * ph.seconds);
    out.cost = { windowSeconds: round((tc1 - tc0) / 1000, 1), cpuSecondsTotal: round(total, 2), decisions: decided, cpuSecondsPer1000Decisions: decided ? round(total / (decided / 1000), 3) : null, perContainer: per, complete: per.every((x) => x.cpuSeconds != null) };
    return out;
  } });

  const ladder = (name, copies, busy) => ({ name, copies, estMs: 5 * STEP + 120000, async run(H) {
    const { h, stoppedAfter } = await runPlan(H, name, ladderSegments(busy), { ladder: true });
    const out = await H.finish(name, h, { test: name, phases: h.phases.map((p) => ({ ...p, busy })), payLimit: normalLimit });
    out.ladder = ladderReport(out, stoppedAfter, h);
    return out;
  } });
  T.push(ladder('ladder', 2, false));
  T.push(ladder('ladder-busy-shop', 2, true));

  T.push({ name: 'lookups-ladder', copies: 2, estMs: 4 * STEP + 120000, async run(H) {
    const segs = LOOKUPS.map((l) => ({ name: `${l} lookups/s`, dur: STEP, pay: 100, look: l }));
    const { h, stoppedAfter } = await runPlan(H, 'lookups-ladder', segs, { ladder: true });
    const out = await H.finish('lookups-ladder', h, { test: 'lookups-ladder', phases: h.phases, payLimit: normalLimit });
    out.ladder = out.phases.map((p, i) => {
      const notRun = stoppedAfter != null && h.phases.findIndex((x) => x.name === stoppedAfter) < i;
      return { lookupsAsked: segs[i].look, lookupsAchieved: notRun ? null : p.lookups.rateAchieved, lookupsInTimeAndFresh: notRun ? null : p.lookups.inTimeAndFreshShare,
        decisionP50: notRun ? null : p.decisions.p50, decisionP95: notRun ? null : p.decisions.p95, decisionP99: notRun ? null : p.decisions.p99,
        decisionsInTimeShare: notRun ? null : p.decisions.inTimeShare, wrong: notRun ? null : p.wrong, judged: p.judged, notRun };
    });
    return out;
  } });

  T.push({ name: 'burst', copies: 2, estMs: 230000, async run(H) {
    const segs = [{ name: 'before', dur: 30000, pay: 100, look: 1000 }, { name: 'burst', dur: 20000, pay: 1000, look: 1000 }, { name: 'after', dur: 60000, pay: 100, look: 1000 }];
    const { h } = await runPlan(H, 'burst', segs);
    const out = await H.finish('burst', h, { test: 'burst', phases: h.phases, payLimit: normalLimit });
    const ph = (n) => out.phases.find((p) => p.name === n);
    out.burst = {};
    for (const n of ['burst', 'after']) {
      const p = ph(n);
      out.burst[n] = { decisionsNotInTime: p.notInTimeShare.decisions, takesAndUndosNotInTime: p.notInTimeShare.takesAndUndos, lookupsNotInTime: p.notInTimeShare.lookups,
        refused: p.decisions.refusedShare, late: p.decisions.lateShare, notSent: p.decisions.notSentShare, wrong: p.wrong, judged: p.judged };
    }
    return out;
  } });

  T.push({ name: 'slow-bank', copies: 2, estMs: 420000, async run(H) {
    const segs = [
      { name: 'bank normal', dur: 20000, pay: 100, look: 1000, busy: true, mode: 'ok' },
      { name: 'bank answers in 3 s', dur: 45000, pay: 100, look: 1000, busy: true, mode: 'slow' },
      { name: 'bank fails every 5th call', dur: 45000, pay: 100, look: 1000, busy: true, mode: 'fail5' },
      { name: 'bank pays without answering every 5th call', dur: 45000, pay: 100, look: 1000, busy: true, mode: 'hang5' },
      { name: 'bank away', dur: 30000, pay: 100, look: 1000, busy: true, mode: 'away' },
      { name: 'bank back', dur: 60000, pay: 100, look: 1000, busy: true, mode: 'ok' },
    ];
    const modes = [];
    const { h } = await runPlan(H, 'slow-bank', segs, { onPhase: (p, i) => {
      const at = p.t0;
      setTimeout(async () => { const r = await H.bank.call({ cmd: 'mode', mode: segs[i].mode, slowMs: 3000 }); modes.push({ phase: p.name, mode: segs[i].mode, at: r.since }); }, Math.max(0, at - now()));
    } });
    const badStart = modes.find((m) => m.mode === 'slow')?.at ?? h.phases[1].t0;
    const back = modes.find((m) => m.phase === 'bank back')?.at ?? h.phases[5].t0;
    const payLimit = (e) => (e + 10000 > badStart && e < back ? Math.max(e + 10000, back + 60000) : e + 10000);
    const out = await H.finish('slow-bank', h, { test: 'slow-bank', phases: h.phases.map((p) => ({ ...p, busy: true })), payLimit });
    const res = out._res;
    const owedBefore = [...res.takeOk.values()].filter((w) => w.e < back);
    const lateIds = new Set(res.lateTakes.map((x) => x.pid));
    const neverIds = new Set(res.wrong.filter((x) => x.cat === 'payouts' && /never paid/.test(x.what)).map((x) => x.id));
    out.slowBank = {
      modes: modes.map((m) => ({ ...m, at: new Date(m.at).toISOString() })),
      phases: out.phases.map((p) => ({ phase: p.name, decisionP50: p.decisions.p50, decisionP99: p.decisions.p99, decisionsInTimeShare: p.decisions.inTimeShare, held: p.held, judged: p.judged })),
      takenBeforeReturn: owedBefore.length,
      takenNotPaid60sAfterReturn: owedBefore.filter((w) => lateIds.has(w.pid) || neverIds.has(w.pid)).length,
    };
    return out;
  } });

  T.push({ name: 'stops', copies: 2, estMs: 1500000, async run(H, ctx) {
    const segs = [{ name: 'stops', dur: 3600000, pay: 100, look: 1000 }];
    const h = await H.traffic('stops', segs);
    const phases = [];
    const windows = [];
    const per = [];
    // The service that publishes the port is never stopped (the owner's condition, which overrides
    // TESTING rule 10's "the front door is killed and started at once").
    const cs = (await H.build.containers()).filter((c) => c.running && c.service !== H.build.door);
    if (!cs.length) ctx.problem('stops: the build has no container other than the front door; nothing to stop');
    await until(h.T0 + 15000);
    phases.push({ name: 'warm-up', t0: h.T0, t1: h.T0 + 15000 });
    for (const c of cs) {
      const door = c.service === H.build.door;
      if (ctx.timeLeft() < 200000) { ctx.problem(`stops: no time left for ${c.name} and the containers after it`); per.push({ container: c.name, notRun: 'no time left' }); continue; }
      const tb = now();
      await until(tb + 10000);
      const tk = now();
      await H.build.kill(c);
      let ts;
      if (door) { await H.build.start(c); ts = now(); }
      else { await until(tk + 30000); await H.build.start(c); ts = now(); }
      const hz = await waitHealthy(H.port, 120000, () => H.probe());
      const th = hz.ok ? hz.firstOkAt : now();
      const downEnd = door ? th : ts;
      phases.push({ name: `${c.name}: before`, t0: tb, t1: tk });
      phases.push({ name: `${c.name}: down`, t0: tk, t1: Math.max(downEnd, tk + 1) });
      if (!door) phases.push({ name: `${c.name}: starting`, t0: ts, t1: Math.max(th, ts + 1) });
      phases.push({ name: `${c.name}: first 60 s after healthy`, t0: Math.max(th, downEnd), t1: th + 60000 });
      phases.push({ name: `${c.name}: after`, t0: th + 60000, t1: th + 70000 });
      windows.push({ kill: tk, health: th });
      await until(th + 5000);
      await H.all({ cmd: 'probe', from: tk - 20000 - h.T0, to: downEnd - h.T0, stride: 10 });
      await until(th + 70000);
      per.push({ container: c.name, frontDoor: door, killedAt: tk, startedAt: ts, healthyAt: th,
        secondsDown: round((ts - tk) / 1000, 1), secondsToHealthy: hz.ok ? round(((hz.lastFailSentAt ?? ts) - ts) / 1000, 1) : null, healthyWithin90s: hz.ok && ((hz.lastFailSentAt ?? ts) - ts) <= 90000 });
    }
    const payLimit = (e) => { let d = e + 10000; for (const w of windows) if (e + 10000 > w.kill && e < w.health + 60000) d = Math.max(d, w.health + 60000); return d; };
    const restartBetween = (a, b) => windows.some((w) => a < w.kill && b > w.kill);
    const out = await H.finish('stops', h, { test: 'stops', stops: true, phases, payLimit, restartBetween });
    const res = out._res;
    const wrongIn = (t0, t1, cats) => res.wrong.filter((x) => x.t >= t0 && x.t < t1 && (!cats || cats.includes(x.cat))).length;
    out.containers = per.map((p) => {
      if (p.notRun) return p;
      const ph = (s) => out.phases.find((x) => x.name === `${p.container}: ${s}`);
      const dn = ph('down'), af = ph('after');
      const w = windows.find((x) => x.kill === p.killedAt);
      const rightShare = (inTime, n, bad) => (n ? round(Math.max(0, inTime * n - bad) / n, 4) : null);
      const late = res.lateTakes.filter((x) => x.takenAt + 10000 > w.kill && x.takenAt < w.health + 60000).length;
      const never = res.wrong.filter((x) => x.cat === 'payouts' && /never paid/.test(x.what) && x.t < w.health + 60000 && x.t + 10000 > w.kill).length;
      return {
        container: p.container, frontDoor: p.frontDoor, secondsDown: p.secondsDown,
        whileDown: {
          decisionsRightAndInTime: rightShare(dn.decisions.inTimeShare ?? 0, dn.decisions.planned, wrongIn(dn.t0 ?? p.killedAt, p.healthyAt, ['decisions', 'groups', 'repeats', 'lost'])),
          takesAndUndosRightAndInTime: rightShare(dn.takesAndUndos.inTimeShare ?? 0, dn.takesAndUndos.n, wrongIn(p.killedAt, p.healthyAt, ['otherAnswers', 'undoneAndTaken'])),
          lookupsRightAndInTime: dn.lookups.inTimeAndFreshShare, n: { decisions: dn.decisions.planned, takesAndUndos: dn.takesAndUndos.n, lookups: dn.lookups.n },
        },
        limitsAfter: {
          healthyWithin90s: p.healthyWithin90s, secondsToHealthy: p.secondsToHealthy,
          owedPaidWithin60sOfHealthy: late === 0 && never === 0, paidLate: late, neverPaid: never,
          readsRightFrom60sAfterHealthy: af ? (af.lookups.staleShare === 0 && af.lookups.wrong === 0) : null,
          met: p.healthyWithin90s && late === 0 && never === 0 && (!af || (af.lookups.staleShare === 0 && af.lookups.wrong === 0)),
        },
        wrongFromKillTo70sAfterHealthy: wrongIn(p.killedAt, p.healthyAt + 70000),
      };
    });
    const ran = out.containers.filter((c) => !c.notRun);
    const score = (c) => Math.min(c.whileDown.decisionsRightAndInTime ?? 1, c.whileDown.takesAndUndosRightAndInTime ?? 1, c.whileDown.lookupsRightAndInTime ?? 1);
    out.worst = ran.length ? ran.reduce((a, b) => (score(b) < score(a) ? b : a)).container : null;
    return out;
  } });

  for (const n of [1, 4]) {
    T.push({ ...ladder(`growth-${n}-copies`, n, false), growth: { copies: n, busy: false } });
    T.push({ ...ladder(`growth-${n}-copies-busy-shop`, n, true), growth: { copies: n, busy: true } });
  }
  return T;
}
