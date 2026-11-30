import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path';
const [dir, which] = process.argv.slice(2);
const C = await import(which === 'indep' ? './check-indep.mjs' : './check.mjs');
const recs = [];
for (const f of fs.readdirSync(dir).filter((f) => /^records-(traffic|final)-w\d+\.ndjson\.gz$/.test(f)))
  for (const l of zlib.gunzipSync(fs.readFileSync(path.join(dir, f))).toString().split('\n')) if (l) recs.push(JSON.parse(l));
const bank = C.bankModel(JSON.parse(fs.readFileSync(path.join(dir, 'bank-final.json'), 'utf8')).calls);
const model = C.buildModel(recs);
const cardResults = new Map(); for (const cm of model.cards.values()) cardResults.set(cm.c, C.checkCard(cm));
const res = C.checkAll(model, bank, { stops: dir.endsWith('stops'), payLimit: (e) => e + 600000, restartBetween: () => false, phaseOf: () => 'x', cardResultsIn: cardResults });
const by = {}; for (const w of res.wrong) by[w.cat + ': ' + (w.what ?? '')] = (by[w.cat + ': ' + (w.what ?? '')] ?? 0) + 1;
console.log(which, path.basename(path.dirname(dir)), path.basename(dir), 'wrong', res.wrong.length, JSON.stringify(by));
console.log(JSON.stringify(globalThis.DBG, null, 0));
