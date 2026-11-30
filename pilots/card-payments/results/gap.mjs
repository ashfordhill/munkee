import fs from 'node:fs';
const [run] = process.argv.slice(2);
const O = '/home/ash/github/munkee-pilot-lanes/card-payments/results/';
const j = JSON.parse(fs.readFileSync(O + run + '.json', 'utf8'));
const st = j.tests.stops;
const bw = (st.containers || []).find((c) => /bank-worker-1/.test(c.name || c.container || ''));
console.log('bank-worker-1 entry:', JSON.stringify(bw).slice(0, 300));
const calls = JSON.parse(fs.readFileSync(O + run + '.files/stops/bank-final.json', 'utf8')).calls;
const wrong = JSON.parse(fs.readFileSync(O + run + '.files/stops/wrong.json', 'utf8'));
for (const w of wrong) {
  const shop = w.id, tRead = w.t, paidRead = w.got[1];
  const pays = calls.filter((c) => c[2] === '/payouts' && c.includes(shop) && c[7] === '201').map((c) => ({ t: c[1], amt: c[6], id: c[3] }));
  // first 201 per payoutId
  const seen = new Map(); for (const p of pays.sort((a, b) => a.t - b.t)) if (!seen.has(p.id)) seen.set(p.id, p);
  const list = [...seen.values()];
  const sumAt = (t) => list.filter((p) => p.t <= t).reduce((s, p) => s + p.amt, 0);
  const now = sumAt(tRead), gap = now - paidRead;
  // which payouts, latest first, would close the gap if missing
  const before = list.filter((p) => p.t <= tRead).sort((a, b) => b.t - a.t);
  const recent = before.filter((p) => p.t > tRead - 5050).reduce((s, p) => s + p.amt, 0);
  console.log(`read at ${new Date(tRead).toISOString().slice(11, 23)} paid=${paidRead} bank201-sum-now=${now} gap=${gap} (payouts 201 in the 5 s before the read: ${recent}); gap minus those: ${gap - recent}`);
  const old = before.filter((p) => p.t <= tRead - 5050);
  // find a small set of older payouts whose sum equals gap-recent (search up to 3 items among the 40 latest older ones)
  const tgt = gap - recent, cand = old.slice(0, 60); let found = null;
  for (let a = 0; a < cand.length && !found; a++) { if (cand[a].amt === tgt) found = [cand[a]];
    for (let b = a + 1; b < cand.length && !found; b++) { if (cand[a].amt + cand[b].amt === tgt) found = [cand[a], cand[b]];
      for (let c = b + 1; c < cand.length && !found; c++) if (cand[a].amt + cand[b].amt + cand[c].amt === tgt) found = [cand[a], cand[b], cand[c]]; } }
  console.log('   older payouts that would explain it:', found ? found.map((p) => `${p.amt} @${new Date(p.t).toISOString().slice(11, 23)}`).join(', ') : 'none found (up to 3)');
}
