// The fixed data and the fixed traffic plan. Everything here is a pure function of the seed, the test
// name and the traffic segments, so every build gets the same requests in the same order.
import { SEED, hashStr, rnd, uuid, shuffle } from './util.mjs';

export const N_TRAFFIC_CARDS = 20000;
export const N_MISUSE_CARDS = 400;
export const N_SCENARIO_CARDS = 1600;
export const N_CARDS = N_TRAFFIC_CARDS + N_MISUSE_CARDS + N_SCENARIO_CARDS;
export const N_SHOPS = 200;
export const LIMITS = [20000, 50000, 100000, 250000];

const S_CARD = hashStr(`card:${SEED}`);
const S_SHOP = hashStr(`shop:${SEED}`);
const S_LIMIT = hashStr(`limit:${SEED}`);

export const cardId = (i) => uuid(S_CARD, i);
export const cardLimit = (i) => (i < N_TRAFFIC_CARDS ? LIMITS[Math.floor(rnd(S_LIMIT, i) * LIMITS.length)] : 1000000);
export const shopId = (i) => uuid(S_SHOP, i); // 0..199 traffic shops, 200 busy shop, 201.. scenario shops
export const BUSY_SHOP = N_SHOPS;
export const MISUSE_SHOP = N_SHOPS + 1;
export const misuseCard = (m) => N_TRAFFIC_CARDS + (m % N_MISUSE_CARDS);
export const scenarioCard = (j) => N_TRAFFIC_CARDS + N_MISUSE_CARDS + j;

let PERM = null;
export function perm() {
  if (!PERM) PERM = shuffle(Array.from({ length: N_TRAFFIC_CARDS }, (_, i) => i), hashStr(`perm:${SEED}`));
  return PERM;
}

// segments: [{ name, dur (ms), pay (per s), look (per s), busy }]
export class Plan {
  constructor(test, segments, opts = {}) {
    this.test = test;
    this.salt = hashStr(`${test}:${SEED}`);
    this.misuse = opts.misuse !== false;
    this.repeatShare = opts.repeatShare ?? 0.02;
    let t = 0, k = 0, j = 0, b = 0;
    this.segs = segments.map((s) => {
      const seg = { ...s, t0: t, k0: k, j0: j, b0: b };
      seg.nPay = Math.round((s.dur * s.pay) / 1000);
      seg.nLook = Math.round((s.dur * s.look) / 1000);
      seg.nBusy = s.busy ? Math.round((s.dur * 10) / 1000) : 0;
      t += s.dur; k += seg.nPay; j += seg.nLook; b += seg.nBusy;
      return seg;
    });
    this.dur = t; this.nPay = k; this.nLook = j; this.nBusy = b;
    this.nMisuse = this.misuse ? Math.floor((t - 2500) / 5000) + 1 : 0;
  }

  segOfPay(k) { let lo = 0, hi = this.segs.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.segs[m].k0 <= k) lo = m; else hi = m - 1; } return this.segs[lo]; }
  segAt(t) { for (const s of this.segs) if (t < s.t0 + s.dur) return s; return this.segs[this.segs.length - 1]; }

  payTime(k) { const s = this.segOfPay(k); return s.t0 + ((k - s.k0) * 1000) / s.pay; }

  // Index of the last payment planned at or before t (or -1).
  payIndexAt(t) {
    if (t < 0) return -1;
    const s = this.segAt(t);
    if (!s.nPay) { return s.k0 - 1; }
    const k = s.k0 + Math.floor(((t - s.t0) * s.pay) / 1000);
    return Math.min(k, s.k0 + s.nPay - 1);
  }

  pay(k) {
    const r = (x) => rnd(this.salt, k, x);
    const s = this.segOfPay(k);
    const t = this.payTime(k);
    const cardIdx = perm()[k % N_TRAFFIC_CARDS];
    const busy = s.busy && r(1) < 0.5;
    const sidx = busy ? BUSY_SHOP : Math.floor(r(2) * N_SHOPS);
    const amt = 100 + Math.floor(r(3) * r(3) * 20000);
    const f = r(4);
    const follow = f < 0.8 ? 'take' : f < 0.9 ? 'undo' : null;
    return {
      k, t, cardIdx, cid: cardId(cardIdx), sid: shopId(sidx), amt,
      pid: uuid(this.salt, k), atOff: Math.round(t),
      follow, followT: t + 1000 + r(5) * 1500,
      repeatT: r(6) < this.repeatShare ? t + 3000 + r(7) * 5000 : null,
      seg: s.name,
    };
  }

  lookTime(j) { let s = this.segs[0]; for (const x of this.segs) if (x.j0 <= j) s = x; return s.t0 + ((j - s.j0) * 1000) / s.look; }
  busyTime(b) { let s = null; for (const x of this.segs) if (x.nBusy && x.b0 <= b) s = x; return s.t0 + ((b - s.b0) * 1000) / 10; }

  // A lookup: { kind: 'card'|'pay'|'shop', id }
  look(j, t) {
    const r = (x) => rnd(this.salt ^ 0x5bd1e995, j, x);
    const u = r(1);
    if (u < 0.3) {
      if (r(2) < 0.01) return { kind: 'pay', id: uuid(this.salt ^ 0x1234567, j), never: true };
      const k = this.payIndexAt(t - 500 - r(3) * 30000);
      if (k >= 0) return { kind: 'pay', id: uuid(this.salt, k) };
    } else if (u < 0.4) {
      return { kind: 'shop', id: shopId(Math.floor(r(4) * N_SHOPS)) };
    }
    if (r(5) < 0.5) {
      const k = this.payIndexAt(t - r(6) * 10000);
      if (k >= 0) return { kind: 'card', id: cardId(perm()[k % N_TRAFFIC_CARDS]) };
    }
    return { kind: 'card', id: cardId(Math.floor(r(7) * N_TRAFFIC_CARDS)) };
  }

  // Misuse chain m: a fresh card, 9 payments of 100 cents chained, at rising by 1 ms.
  misuseChain(m) {
    const ci = misuseCard(m);
    return { m, t: 2500 + m * 5000, cardIdx: ci, cid: cardId(ci), sid: shopId(MISUSE_SHOP),
      pids: Array.from({ length: 9 }, (_, i) => uuid(this.salt ^ 0x77, m * 16 + i)) };
  }
}
