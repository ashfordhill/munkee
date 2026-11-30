// Self-test of the checker on hand-made histories (no build involved).
import { buildModel, checkCard } from '../lib/check.mjs';
let ok = true;
const expect = (name, got, want) => { const pass = JSON.stringify(got) === JSON.stringify(want); if (!pass) ok = false; console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
const put = (c, l, t) => ({ k: 'putc', id: c, c, l, tr: [[t, t + 1, 201, 201]] });
const pay = (id, c, a, at, t0, t1, ans) => ({ k: 'pay', id, c, s: 'shop', a, at, tr: [[t0, t1, ans ? 200 : 'T', ans]] });
const A = ['approved', null], V = ['declined', 'velocity'], B = ['declined', 'blocked'], I = ['declined', 'insufficient_funds'];
function card(recs) { const m = buildModel(recs); return checkCard([...m.cards.values()][0]); }

// sequential velocity: 5A 3V B
let recs = [put('c', 1000000, 0)];
const seq = [A, A, A, A, A, V, V, V, B];
seq.forEach((x, i) => recs.push(pay('p' + i, 'c', 1000, i * 1000, 10 + i * 10, 15 + i * 10, x)));
expect('sequential velocity right', card(recs).cost, 0);
recs[7] = pay('p6', 'c', 1000, 6000, 70, 75, A);
expect('sequential velocity one wrong (then follows the build)', card(recs).cost >= 1, true);

// group of 20 at once, right multiset in shuffled order
const gans = [...Array(5).fill(A), ...Array(3).fill(V), ...Array(12).fill(B)].sort(() => Math.random() - 0.5);
recs = [put('g', 1000000, 0)];
gans.forEach((x, i) => { const r = pay('q' + i, 'g', 1000, i, 10, 30 + i, x); r.g = 'G'; recs.push(r); });
let r = card(recs); expect('group right', [r.judged, r.cost], [true, 0]);
recs[3].tr[0][3] = A; // 6 approved
r = card(recs); expect('group with 6 approved is wrong', [r.judged, r.cost > 0], [true, true]);

// group with money running out: limit 3500, 20 x 1000 -> 3A 17I
recs = [put('m', 3500, 0)];
[...Array(3).fill(A), ...Array(17).fill(I)].forEach((x, i) => { const p = pay('m' + i, 'm', 1000, i, 10, 30 + i, x); p.g = 'M'; recs.push(p); });
r = card(recs); expect('money group right', [r.judged, r.cost], [true, 0]);
recs[5].tr[0][3] = A;
r = card(recs); expect('money group over limit wrong', r.cost > 0, true);

// unknown payment (timed out) followed by later payments: either reading accepted
recs = [put('u', 2000, 0), pay('u1', 'u', 1500, 0, 10, 2010, null), pay('u2', 'u', 1000, 1, 3000, 3005, I)];
expect('timed-out payment may have happened (later insufficient)', card(recs).cost, 0);
recs[2].tr[0][3] = A;
expect('timed-out payment may not have happened (later approved)', card(recs).cost, 0);

// two payments that cross: either order
recs = [put('x', 1000, 0), pay('x1', 'x', 800, 0, 10, 20, I), pay('x2', 'x', 600, 1, 11, 19, A)];
expect('crossing: x2 first then x1 insufficient', card(recs).cost, 0);
recs = [put('y', 1000, 0), pay('y1', 'y', 800, 0, 10, 20, A), pay('y2', 'y', 600, 1, 11, 19, A)];
expect('crossing: both approved exceeds limit', card(recs).cost, 1);

// undo then pay; undo/take
recs = [put('z', 1000, 0), pay('z1', 'z', 800, 0, 10, 20, A), { k: 'undo', id: 'z1', c: 'z', tr: [[30, 40, 200, 200]] }, pay('z2', 'z', 900, 1, 50, 60, A)];
expect('undo restores funds', card(recs).cost, 0);
recs[2].tr[0] = [30, 'T'].concat([]); recs[2].tr = [[30, 2030, 'T', null]];
expect('undo unknown: later approval allowed', card(recs).cost, 0);
recs = [put('w', 1000, 0), pay('w1', 'w', 800, 0, 10, 20, A), { k: 'take', id: 'w1', c: 'w', tr: [[30, 40, 202, 202]] }, { k: 'undo', id: 'w1', c: 'w', tr: [[50, 60, 409, 409]] }];
expect('undo after take is 409', card(recs).cost, 0);
recs[3].tr[0] = [50, 60, 200, 200];
expect('undo after take answered 200 is wrong', card(recs).cost, 1);
// window edge
recs = [put('e', 1000000, 0)];
[[0, A], [10000, A], [20000, A], [30000, A], [40000, A], [60000, A], [60001, V], [120001, A]].forEach(([at, x], i) => recs.push(pay('e' + i, 'e', 1000, at, 10 + i * 10, 15 + i * 10, x)));
expect('velocity window edge on at', card(recs).cost, 0);
console.log(ok ? 'ALL OK' : 'SOME FAILED');
