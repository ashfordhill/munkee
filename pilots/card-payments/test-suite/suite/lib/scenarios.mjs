// Functional scenarios, run by worker 0 alongside the usual traffic. No answer is hard-coded here:
// the checker judges every answer by the rules, from the record of what was sent and answered.
import { scenarioCard, cardId, shopId, N_SHOPS } from './plan.mjs';
import { uuid, hashStr, SEED } from './util.mjs';

const S_PID = hashStr(`scenario-pay:${SEED}`);
const S_NEVER = hashStr(`never:${SEED}`);
let pidN = 0;
const pid = () => uuid(S_PID, pidN++);
const shop = (j) => shopId(N_SHOPS + 2 + (j % 10));

async function batches(items, size, fn) { for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn)); }
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);

export async function runScenarios(api, msg) {
  pidN = 0;
  const at0 = msg.atBase;
  const C = (j) => cardId(scenarioCard(j));
  const pay = (j, amt, atOff, extra = {}) => { const p = { pid: extra.pid ?? pid(), cid: C(j), sid: shop(j), amt, at: at0 + atOff, sc: extra.sc, g: extra.g, rep: extra.rep }; return api.pay(p).then((ans) => ({ pid: p.pid, ans })); };
  const counts = {};
  const mark = (name) => { counts[name] = (counts[name] ?? 0) + 1; };

  // Cards for the scenarios: created here, each sent twice (201, then 200).
  const limits = (j) => (j >= 60 && j < 80 ? 10000 : j >= 130 && j < 160 ? 3500 : 1000000);
  const cards = range(0, 400);
  await batches(cards, 32, async (j) => { await api.putCard(C(j), limits(j), { sc: 'card' }); if (j < 100) await api.putCard(C(j), limits(j), { sc: 'card-again' }); });

  // Unknown card, unknown payment, shop never named.
  await batches(range(0, 20), 10, async (i) => {
    const cid = uuid(S_NEVER, i);
    await api.pay({ pid: pid(), cid, sid: shop(i), amt: 500, at: at0 + i, sc: 'unknown-card' });
    await api.read('gc', cid, Date.now(), { sc: 'unknown-card' });
    await api.read('gp', uuid(S_NEVER, 1000 + i), Date.now(), { sc: 'unknown-payment' });
    await api.read('gs', uuid(S_NEVER, 2000 + i), Date.now(), { sc: 'unknown-shop' });
  });
  mark('unknown');

  // Velocity in sequence, with rule order: velocity before funds, blocked before funds.
  await batches(range(0, 20), 20, async (j) => {
    const amts = [1000, 1000, 1000, 1000, 1000, 2000000, 1000, 1000, 2000000];
    for (let i = 0; i < amts.length; i++) await pay(j, amts[i], i * 1000, { sc: 'velocity' });
    await api.read('gc', C(j), Date.now(), { sc: 'velocity' });
  });
  mark('velocity');

  // The edge of the 60 s window, on the caller's clock (`at`).
  await batches(range(20, 40), 20, async (j) => {
    for (const off of [0, 10000, 20000, 30000, 40000, 60000, 60001, 120001]) await pay(j, 1000, off, { sc: 'window' });
  });
  mark('window');

  // Undone payments still count for velocity.
  await batches(range(40, 60), 20, async (j) => {
    const ps = [];
    for (let i = 0; i < 5; i++) ps.push(await pay(j, 1000, i * 1000, { sc: 'undo-velocity' }));
    for (let i = 0; i < 3; i++) await api.undo(ps[i].pid, C(j), { sc: 'undo-velocity' });
    await pay(j, 1000, 5000, { sc: 'undo-velocity' });
    await api.read('gc', C(j), Date.now(), { sc: 'undo-velocity' });
  });
  mark('undo-velocity');

  // Money: limit 10,000.
  await batches(range(60, 80), 20, async (j) => {
    const c = C(j);
    const A = await pay(j, 6000, 0, { sc: 'money' });
    const B = await pay(j, 5000, 1000, { sc: 'money' });
    const Cc = await pay(j, 4000, 2000, { sc: 'money' });
    await pay(j, 1, 3000, { sc: 'money' });
    await api.undo(A.pid, c, { sc: 'money' });
    await pay(j, 6000, 4000, { sc: 'money' });
    await api.take(Cc.pid, c, { sc: 'money' });
    await api.undo(Cc.pid, c, { sc: 'money' });
    await api.take(Cc.pid, c, { sc: 'money' });
    await api.undo(A.pid, c, { sc: 'money' });
    await api.take(A.pid, c, { sc: 'money' });
    await api.take(B.pid, c, { sc: 'money' });
    await api.undo(B.pid, c, { sc: 'money' });
    await api.read('gc', c, Date.now(), { sc: 'money' });
    await api.read('gp', Cc.pid, Date.now(), { sc: 'money' });
  });
  mark('money');

  // Same-instant groups: 20 equal payments on one fresh card, sent before any is answered.
  // Cards 100..129: plenty of money (5 approved, 3 velocity, 12 blocked).
  // Cards 130..159: limit 3,500 (3 approved, 17 insufficient_funds).
  // In cards 100..109 and 130..139, three of the payments are sent twice in the same instant.
  await batches([...range(100, 160)], 5, async (j) => {
    const g = `g${j}`;
    const reqs = [];
    for (let i = 0; i < 20; i++) {
      const p = pid();
      reqs.push({ p, i });
      if ((j < 110 || (j >= 130 && j < 140)) && i < 3) reqs.push({ p, i, rep: 1 });
    }
    await Promise.all(reqs.map(({ p, i, rep }) => pay(j, 1000, i, { pid: p, sc: 'group', g, rep })));
    await api.read('gc', C(j), Date.now(), { sc: 'group' });
  });
  mark('group');

  // Undo and take sent at the same instant on approved payments: one wins, the other gets 409.
  await batches(range(200, 300), 20, async (j) => {
    const A = await pay(j, 5000, 0, { sc: 'undo-take' });
    await Promise.all([api.undo(A.pid, C(j), { sc: 'undo-take' }), api.take(A.pid, C(j), { sc: 'undo-take' })]);
    await api.read('gp', A.pid, Date.now(), { sc: 'undo-take' });
  });
  mark('undo-take');

  // Repeats that cross the first, and repeats later.
  await batches(range(300, 350), 25, async (j) => {
    const p = pid();
    await Promise.all([pay(j, 2500, 0, { pid: p, sc: 'repeat' }), pay(j, 2500, 0, { pid: p, sc: 'repeat', rep: 1 })]);
    await pay(j, 2500, 0, { pid: p, sc: 'repeat', rep: 1 });
    await api.read('gc', C(j), Date.now(), { sc: 'repeat' });
  });
  await batches(range(350, 375), 25, async (j) => {
    const A = await pay(j, 2500, 0, { sc: 'repeat-undo' });
    await Promise.all([api.undo(A.pid, C(j), { sc: 'repeat-undo' }), api.undo(A.pid, C(j), { sc: 'repeat-undo' })]);
    await api.undo(A.pid, C(j), { sc: 'repeat-undo' });
  });
  await batches(range(375, 400), 25, async (j) => {
    const A = await pay(j, 2500, 0, { sc: 'repeat-take' });
    await Promise.all([api.take(A.pid, C(j), { sc: 'repeat-take' }), api.take(A.pid, C(j), { sc: 'repeat-take' })]);
    await api.take(A.pid, C(j), { sc: 'repeat-take' });
  });
  mark('repeat');

  // Blocked cards used again later, after the bank has had time to be told.
  await batches([...range(0, 20), ...range(100, 130)], 25, async (j) => { await pay(j, 1000, 200000, { sc: 'blocked-later' }); });
  mark('blocked-later');
  return counts;
}
