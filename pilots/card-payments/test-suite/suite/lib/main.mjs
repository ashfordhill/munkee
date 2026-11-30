// Entry point: node main.mjs --dir <build> --project <name> --port <port> --out <result.json> [--only a,b]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { now, round, run, iso, delay } from './util.mjs';
import { Build, sweep, waitHealthy, CPU_LIMIT, MEM_LIMIT } from './compose.mjs';
import { Harness, W, CATS } from './harness.mjs';
import { makeTests } from './tests.mjs';
import { phaseStats, generatorHealth } from './metrics.mjs';
import { SEED } from './util.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1]?.startsWith('--') ? 'true' : arr[i + 1]]] : a), []));
for (const k of ['dir', 'project', 'port', 'out']) if (!args[k]) { console.error(`missing --${k}`); process.exit(2); }
const PORT = Number(args.port), BANK_PORT = PORT + 1, CALIB_PORT2 = PORT + 2;
const OUT = path.resolve(args.out);
const FILES = OUT.replace(/\.json$/, '') + '.files';
const BUDGET_MS = Number(args['budget-min'] ?? 100) * 60000;
const T_START = now();
const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)} +${Math.round((now() - T_START) / 1000)}s]`, ...a);
fs.mkdirSync(FILES, { recursive: true });

const result = {
  suite: { version: 1, seed: SEED, entry: 'suite/run.sh', budgetMinutes: BUDGET_MS / 60000, only: args.only ?? null },
  startedAt: iso(Date.now()), finishedAt: null,
  conditions: {}, generatorCheck: {}, results: {}, tests: {}, notResults: [], problems: [],
};
const problem = (s) => { log('PROBLEM', s); result.problems.push(s); };
const write = () => fs.writeFileSync(OUT, JSON.stringify(result, (k, v) => (k.startsWith('_') ? undefined : v === Infinity ? 'Infinity' : v), 2));

let H = null, build = null;
async function cleanup() {
  try { if (build) await build.down(); } catch (e) { problem(`down failed: ${e}`); }
  await sweep(args.project);
  await sweep(`${args.project}-calib`);
  H?.stop();
}
let cleaning = false;
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { if (cleaning) return; cleaning = true; problem(`stopped by ${sig}`); result.finishedAt = iso(Date.now()); write(); await cleanup(); process.exit(1); });

async function conditions() {
  const dv = await run('docker', ['version', '--format', '{{.Server.Version}}']);
  const cv = await run('docker', ['compose', 'version', '--short']);
  const di = await run('docker', ['info', '--format', '{{.NCPU}} {{.MemTotal}} {{.OperatingSystem}} {{.KernelVersion}}']);
  const [ncpu, mem, ...rest] = di.stdout.trim().split(' ');
  result.conditions = {
    limitsSet: { cpusPerContainer: CPU_LIMIT, memoryBytesPerContainer: MEM_LIMIT, swap: 'none (memswap = memory)' },
    machine: { cpusSeenByDocker: Number(ncpu), memoryBytesSeenByDocker: Number(mem), os: rest.join(' '), cpuModel: os.cpus()[0]?.model, hostCpus: os.cpus().length,
      cpusTheSuiteMayUse: os.availableParallelism(), hostMemoryBytes: os.totalmem(), loadAverageAtStart: os.loadavg() },
    docker: { server: dv.stdout.trim(), compose: cv.stdout.trim() },
    generator: { workers: W, node: process.version, tryTimeoutMs: 2000, maxOutstandingPerWorker: 1500, openLoop: true },
    ports: { frontDoor: PORT, bank: BANK_PORT, calibrationNodeDoor: CALIB_PORT2, used: `${PORT}-${PORT + 2}` },
  };
}

// The generator check: the top step of each ladder against two front doors that only pass requests on.
async function calibrate() {
  const dir = path.join(HERE, '..', 'calib');
  const proj = `${args.project}-calib`;
  const env = { ...process.env, PORT: String(PORT), PORT2: String(CALIB_PORT2) };
  const dc = (a) => run('docker', ['compose', '--project-directory', dir, '-p', proj, ...a], { env, cwd: dir });
  const gc = { what: 'Top step of each ladder sent for 10 s to a pass-through front door (0.5 core, 1 GB) in front of an unlimited backend that answers at once. Shows whether the generator can send the step, and whether a door that only passes requests on can carry it.', doors: {} };
  try {
    const u = await dc(['up', '-d']);
    if (u.code) throw new Error(u.stderr.slice(-500));
    const top = [
      { name: 'payments ladder top: 1600 payments/s + 1000 lookups/s', pay: 1600, look: 1000 },
      { name: 'lookups ladder top: 100 payments/s + 8000 lookups/s', pay: 100, look: 8000 },
      { name: 'burst: 1000 payments/s + 1000 lookups/s', pay: 1000, look: 1000 },
    ];
    // nginx is also tried at every step of the lookups ladder, to find the highest one a door that only
    // passes requests on can carry at 0.5 core (TESTING rule 9).
    const lookSteps = [2000, 4000].map((l) => ({ name: `lookups ladder: 100 payments/s + ${l} lookups/s`, pay: 100, look: l, lookStep: l }));
    top[1].lookStep = 8000;
    for (const [door, port] of [['nginx', PORT], ['node', CALIB_PORT2]]) {
      const steps = door === 'nginx' ? [top[0], top[2], ...lookSteps, top[1]] : top;
      const hz = await waitHealthy(port, 60000, () => H.probe(port));
      if (!hz.ok) { gc.doors[door] = { error: 'calibration door not healthy' }; continue; }
      await H.all({ cmd: 'target', port });
      gc.doors[door] = [];
      for (const s of steps) {
        await H.all({ cmd: 'drop' }); await H.all({ cmd: 'reset' }); await H.bank.call({ cmd: 'reset' });
        const h = await H.traffic(`calibration-${door}`, [{ name: s.name, dur: 10000, pay: s.pay, look: s.look }], { misuse: false, repeatShare: 0 });
        while (now() < h.end + 2500) await delay(250);
        await H.stopTraffic();
        await H.settle(5000);
        const { recs } = await H.flush(path.join(FILES, 'calibration'), `${door}`);
        const p = h.phases[0];
        const st = phaseStats(recs, new Map(recs.filter((r) => r.k?.startsWith('g')).map((r) => [r, { v: 'ok' }])), p.t0, p.t1, { payRate: s.pay });
        const g = generatorHealth(recs, recs.filter((r) => r.k === 'cpu'), [], [], p.t0, p.t1);
        gc.doors[door].push({ step: s.name, decisionsAchievedPerSecond: st.decisions.rateAchieved, decisionsInTime: st.decisions.inTimeShare, decisionP99: st.decisions.p99,
          lookupsAchievedPerSecond: st.lookups.rateAchieved, lookupsInTime: st.lookups.inTimeAndFreshShare, takesAndUndosInTime: st.takesAndUndos.inTimeShare,
          generator: { sendLagMs: g.sendLagMs, workerCpuMaxShare: g.workerCpuMaxShare, ok: g.ok }, doorCarriedIt: (st.decisions.inTimeShare ?? 0) >= 0.99 && (st.lookups.inTimeAndFreshShare ?? 0) >= 0.99, lookStep: s.lookStep });
        log(`calibration ${door}: ${s.name}: decisions in time ${st.decisions.inTimeShare}, lookups in time ${st.lookups.inTimeAndFreshShare}, send lag p99 ${g.sendLagMs.p99} ms, worker cpu ${g.workerCpuMaxShare}`);
      }
    }
  } catch (e) { problem(`calibration failed: ${e.message ?? e}`); }
  await dc(['down', '-v', '-t', '2']);
  await sweep(proj);
  await H.all({ cmd: 'target', port: PORT });
  await H.all({ cmd: 'drop' }); await H.all({ cmd: 'reset' });
  gc.inEveryStep = 'Every phase of every test also carries `generator`: send lag (sent minus planned), worker CPU share, bank answer time and CPU. A phase where the send lag p99 > 25 ms, a worker or the bank used > 85% of a core, or the bank took > 25 ms to answer while it should answer at once, is "not judged" (held: null).';
  // The highest lookups step the nginx pass-through door carried (1,000 is the usual traffic, always kept).
  let ceiling = 1000;
  for (const x of (Array.isArray(gc.doors.nginx) ? gc.doors.nginx : []).filter((x) => x.lookStep).sort((a, b) => a.lookStep - b.lookStep)) { if (x.doorCarriedIt && x.generator.ok) ceiling = x.lookStep; else break; }
  gc.passThroughLookupsCeiling = ceiling;
  gc.ceilingRule = 'Lookups-ladder steps above passThroughLookupsCeiling are beyond what a door that only passes requests on carries at 0.5 core on this machine; their figures are kept under notResults, not results (TESTING rule 9). The Node door is shown for information: a front door written in Node caps a build at a lower rate, which is the build\'s choice.';
  const nginxGen = (Array.isArray(gc.doors.nginx) ? gc.doors.nginx : []).filter((x) => x.doorCarriedIt);
  const allOk = nginxGen.length > 0 && nginxGen.every((x) => x.generator?.ok);
  gc.generatorNeverTheLimitInCalibration = allOk;
  if (!allOk) problem('calibration: the generator lagged while a pass-through door was carrying the load; see generatorCheck');
  result.generatorCheck = gc;
}

async function main() {
  await conditions();
  H = new Harness({ build: null, port: PORT, bankPort: BANK_PORT, filesDir: FILES, log });
  await H.start();
  build = new Build({ dir: args.dir, project: args.project, port: PORT, bankPort: BANK_PORT, workDir: FILES, log });
  H.build = build;
  await sweep(args.project);
  await build.resolve();
  result.conditions.services = build.services.map((s) => ({ name: s.name, builtByTheBuild: s.built, frontDoor: s.frontDoor, image: s.image, copiesGivenByBuild: s.ownReplicas }));
  if (args['no-calibration'] !== 'true') { log('calibration'); await calibrate(); } else result.generatorCheck = { skipped: true };
  build.generate(2);
  log('building images');
  const tb = now();
  try { await build.buildImages(); } catch (e) { problem(String(e.message)); }
  result.conditions.secondsToBuildImages = round((now() - tb) / 1000, 1);
  const only = args.only ? new Set(args.only.split(',')) : null;
  const tests = makeTests().filter((t) => !only || only.has(t.name));
  let startCost = 120000;
  const ctx = { timeLeft: () => BUDGET_MS - 240000 - (now() - T_START), problem };
  result.conditions.perTest = {};
  for (const t of tests) {
    const need = t.estMs + startCost + 60000;
    if (ctx.timeLeft() < need) { problem(`${t.name}: not run, not enough time left (${Math.round(ctx.timeLeft() / 1000)} s left, needs about ${Math.round(need / 1000)} s)`); result.tests[t.name] = { notRun: 'not enough time left' }; continue; }
    log(`test ${t.name} (copies ${t.copies})`);
    const t0 = now();
    H.problems = [];
    let startup;
    try {
      startup = await H.freshStart(t.copies);
      startCost = Math.max(60000, startup.secondsToKnownState * 1000 + 30000);
      result.conditions.perTest[t.name] = { copies: t.copies, ...startup.conditions };
      log(`  known state after ${startup.secondsToKnownState} s (healthy ${startup.secondsToHealthy} s, loaded ${startup.secondsToLoad} s)`);
      const out = await t.run(H, ctx);
      delete startup.conditions;
      result.tests[t.name] = { copies: t.copies, startedAt: iso(Date.now() - (now() - t0)), seconds: round((now() - t0) / 1000, 0), startup, ...out, problems: [...H.problems, ...out.problems] };
      for (const k of ['_recs', '_res', '_bank']) delete result.tests[t.name][k];
      log(`  done in ${Math.round((now() - t0) / 1000)} s: ${out.wrong.total} wrong ${JSON.stringify(out.wrong.byCategory)}`);
    } catch (e) {
      problem(`${t.name}: stopped by an error: ${e.stack ?? e}`);
      result.tests[t.name] = { copies: t.copies, error: String(e.message ?? e), startup, problems: H.problems };
      try { await H.stopTraffic(); await H.all({ cmd: 'giveup' }); await H.all({ cmd: 'drop' }); } catch { /* ignore */ }
    }
    for (const p of result.tests[t.name].problems ?? []) problem(`${t.name}: ${p}`);
    assemble();
    write();
  }
}

// ------------------------------------------------------------------ the reported numbers
const MOVED = {
  decisions: 'Where a card\'s state lives, and whether requests for one card are handled in order across copies.',
  otherAnswers: 'How undo, take and card creation are guarded and ordered with the card\'s other changes.',
  groups: 'How changes to one card are guarded when many arrive at once.',
  repeats: 'How repeats are recognised, also when they cross the first.',
  undoneAndTaken: 'How two changes to one payment are guarded.',
  totals: 'Totals kept beside the records instead of from them; lost updates.',
  payouts: 'How a state change and the call to the bank are tied together; retries with the same id.',
  blocks: 'Doing a thing once: how the block and the call to the bank are tied together.',
  lost: 'Whether a request is stored safely before it is answered.',
  reads: 'Read models, caches and totals kept apart from the records they summarise.',
};
const W_ID = { decisions: 'W1', otherAnswers: 'W1', groups: 'W2', repeats: 'W3', undoneAndTaken: 'W4', totals: 'W5', payouts: 'W6', blocks: 'W7', lost: 'W8', reads: 'W9' };

function assemble() {
  const R = {};
  const T = result.tests;
  const ran = Object.entries(T).filter(([, t]) => t.wrong);
  // wrong results
  const wr = {};
  for (const c of CATS) {
    const byTest = Object.fromEntries(ran.map(([n, t]) => [n, t.wrong.byCategory[c]]));
    wr[c] = { id: W_ID[c], value: Object.values(byTest).reduce((a, b) => a + b, 0), byTest, movedBy: MOVED[c] };
  }
  R.wrongResults = { total: Object.values(wr).reduce((a, x) => a + x.value, 0), counts: wr, testsRun: ran.map(([n]) => n), testsNotRun: Object.entries(T).filter(([, t]) => !t.wrong).map(([n]) => n),
    movedBy: 'The sum of the counts below; each is moved by the design named on it. Each wrong result is counted once, in the phase where its request was sent (or "after the last step" for totals read after traffic).' };
  if (T.ladder?.ladder) R.decisionsPerSecondHeld = { value: T.ladder.ladder.highestHeld, unit: 'payments/s', copies: 2, ladder: T.ladder.ladder.steps, firstFailure: T.ladder.ladder.firstFailure, wrongAfterLastStep: T.ladder.ladder.wrongAfterLastStep,
    movedBy: 'How a card\'s state is reached: a lock in a shared store, or state divided by card; what every decision passes through.' };
  if (T.usual?.phases) { const p = T.usual.phases.find((x) => x.name === 'usual'); R.decisionTimeUsual = { p50Ms: p.decisions.p50, p99Ms: p.decisions.p99, inTimeShare: p.decisions.inTimeShare, judged: p.judged, movedBy: 'Hops and stores on the way to a decision.' }; }
  if (T['lookups-ladder']?.ladder) {
    const ceil = result.generatorCheck.passThroughLookupsCeiling ?? 8000;
    R.decisionsWhileLookupsClimb = { ladder: T['lookups-ladder'].ladder.filter((s) => s.lookupsAsked <= ceil), stepsAbovePassThroughCeilingInNotResults: T['lookups-ladder'].ladder.filter((s) => s.lookupsAsked > ceil).map((s) => s.lookupsAsked),
      movedBy: 'Whether looking and deciding share anything: the same process, store, lock or front door.' };
  }
  if (T['ladder-busy-shop']?.ladder) R.busyShop = { value: T['ladder-busy-shop'].ladder.highestHeld, unit: 'payments/s, half at one shop', ladder: T['ladder-busy-shop'].ladder.steps, firstFailure: T['ladder-busy-shop'].ladder.firstFailure,
    movedBy: 'What every payment at one shop contends for (one row, one counter, one lock); how the shop\'s totals are kept fresh.' };
  const g = { plain: {}, busyShop: {} };
  if (T.ladder?.ladder) g.plain['2'] = T.ladder.ladder.highestHeld;
  if (T['ladder-busy-shop']?.ladder) g.busyShop['2'] = T['ladder-busy-shop'].ladder.highestHeld;
  for (const n of [1, 4]) {
    if (T[`growth-${n}-copies`]?.ladder) g.plain[String(n)] = T[`growth-${n}-copies`].ladder.highestHeld;
    if (T[`growth-${n}-copies-busy-shop`]?.ladder) g.busyShop[String(n)] = T[`growth-${n}-copies-busy-shop`].ladder.highestHeld;
  }
  R.growthWithCopies = { highestStepHeld: g, unit: 'payments/s', movedBy: 'Whether copies divide the cards between them or contend for one store or lock; what stays single.' };
  if (T['slow-bank']?.slowBank) R.slowBank = { ...T['slow-bank'].slowBank, movedBy: 'Whether the bank call sits inside a request or holds anything a decision needs; retries with the same id.' };
  if (T.stops?.containers) R.oneContainerStopped = { containers: T.stops.containers, worst: T.stops.worst,
    movedBy: 'What each part is the only holder of; what has a second copy; how the front door handles a copy that is gone.', note: 'Recovery times are shown but not ranked: inside the limit they are decided by retry intervals.' };
  if (T.burst?.burst) R.burst = { decisionsNotInTimeDuringBurst: T.burst.burst.burst.decisionsNotInTime, decisionsNotInTimeInThe60sAfter: T.burst.burst.after.decisionsNotInTime,
    lookupsNotInTimeDuringBurst: T.burst.burst.burst.lookupsNotInTime, lookupsNotInTimeInThe60sAfter: T.burst.burst.after.lookupsNotInTime, judged: T.burst.burst.burst.judged && T.burst.burst.after.judged,
    movedBy: 'Queues and how overload is handled: whether a backlog builds and how fast it drains.' };
  if (T.usual?.cost) R.cost = { cpuSecondsPer1000Decisions: T.usual.cost.cpuSecondsPer1000Decisions, cpuSecondsTotal: T.usual.cost.cpuSecondsTotal, windowSeconds: T.usual.cost.windowSeconds, complete: T.usual.cost.complete,
    movedBy: 'Hops and stores each payment and each lookup passes through; work done per request.' };
  result.results = R;
  // measured but not defended
  const nr = [];
  if (T.burst?.burst) nr.push({ name: 'burst: refused and late apart', value: { burst: { refused: T.burst.burst.burst.refused, late: T.burst.burst.burst.late, notSent: T.burst.burst.burst.notSent }, after: { refused: T.burst.burst.after.refused, late: T.burst.burst.after.late } },
    reason: 'The split between 503 and late answers can be set by one queue-length or time-out setting a builder picks at will; only their sum is a result.' });
  for (const n of ['ladder-busy-shop', 'growth-1-copies-busy-shop', 'growth-4-copies-busy-shop']) if (T[n]?.phases) nr.push({ name: `${n}: how far behind the busy shop's totals were (p99 ms)`, value: T[n].phases.map((p) => ({ step: p.name, lagP99Ms: p.busyShopReads?.lagP99Ms ?? null })),
    reason: 'Inside the 5 s the routes allow, this is decided by a flush interval a builder can pick at will. It is used only as pass/fail inside "held".' });
  if (T.stops?.containers) nr.push({ name: 'stops: seconds to healthy after start', value: T.stops.containers.map((c) => ({ container: c.container, seconds: c.limitsAfter?.secondsToHealthy ?? null })), reason: 'Judged against the 90 s limit only (TESTING rule 6).' });
  if (T['slow-bank']?.payouts) nr.push({ name: 'slow bank: seconds from take to 201', value: { p50: T['slow-bank'].payouts.secondsToPaidP50, p99: T['slow-bank'].payouts.secondsToPaidP99 }, reason: 'Inside the 60 s limit this is decided by a retry interval.' });
  for (const [n, t] of ran) nr.push({ name: `${n}: time to a known state (s)`, value: t.startup, reason: 'Start-up and loading time: decided by images and store start-up, not judged by the routes.' });
  if (T.functional?.phases) nr.push({ name: 'functional: decision times', value: T.functional.phases.map((p) => ({ phase: p.name, p50: p.decisions.p50, p99: p.decisions.p99 })), reason: 'Scenarios send bursts of same-instant requests on top of the usual traffic; these times depend on how the scenarios happen to overlap.' });
  if (T['lookups-ladder']?.ladder) { const ceil = result.generatorCheck.passThroughLookupsCeiling ?? 8000; const above = T['lookups-ladder'].ladder.filter((s) => s.lookupsAsked > ceil);
    if (above.length) nr.push({ name: 'decision time at lookups steps above what a pass-through door carries', value: above, reason: `A door that only passes requests on, at 0.5 core, did not carry more than ${ceil} lookups/s here (generatorCheck); above that the front door's limit, not the build's design, may decide (TESTING rule 9).` }); }
  nr.push({ name: 'rates as absolute figures', value: null, reason: 'One machine sets them; only the comparison between builds counts, and only where larger than the difference between a build\'s own two runs.' });
  result.notResults = nr;
}

main().catch((e) => problem(`suite stopped by an error: ${e.stack ?? e}`)).finally(async () => {
  result.finishedAt = iso(Date.now());
  result.suite.minutes = round((now() - T_START) / 60000, 1);
  assemble();
  write();
  await cleanup();
  const left = await run('docker', ['ps', '-a', '-q', '--filter', `label=com.docker.compose.project=${args.project}`]);
  if (left.stdout.trim()) { problem('containers were left running after the end'); write(); }
  log(`result written to ${OUT}`);
  process.exit(0);
});
