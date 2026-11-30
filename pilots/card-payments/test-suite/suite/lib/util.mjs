// Shared helpers: clock, seeded randomness, ids, percentiles, process execution.
import { execFile } from 'node:child_process';

export const SEED = 20261129;

// One clock for every process of the suite: wall-clock based, sub-millisecond.
export function now() { return performance.timeOrigin + performance.now(); }

// 32-bit string hash (FNV-1a), used to derive independent seeded streams.
export function hashStr(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

// splitmix32: a random value in [0,1) for (stream, index); the same on every run and machine.
export function rnd(stream, i, salt = 0) {
  let z = (Math.imul(stream ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(i + 1, 0xc2b2ae35) + Math.imul(salt + 7, 0x27d4eb2f)) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  z = (z ^ (z >>> 16)) >>> 0;
  return z / 4294967296;
}

// A seeded sequential PRNG (mulberry32).
export function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HEX = '0123456789abcdef';
// Deterministic version-4 UUID for (stream, index).
export function uuid(stream, i) {
  let s = '';
  for (let k = 0; k < 32; k++) {
    let v = Math.floor(rnd(stream, i, 1000 + k) * 16);
    if (k === 12) v = 4;
    if (k === 16) v = 8 + (v & 3);
    s += HEX[v];
    if (k === 7 || k === 11 || k === 15 || k === 19) s += '-';
  }
  return s;
}

export function shuffle(arr, seed) {
  const r = prng(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Percentile over values where Infinity means "never answered in time".
export function pct(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  const v = sorted[idx];
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

export function summarize(values) {
  const s = Float64Array.from(values).sort();
  return { n: s.length, p50: pct(s, 50), p95: pct(s, 95), p99: pct(s, 99) };
}

export function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 256 * 1024 * 1024, timeout: opts.timeout ?? 600000, env: opts.env ?? process.env, cwd: opts.cwd },
      (err, stdout, stderr) => resolve({ code: err ? (err.code ?? 1) : 0, stdout: String(stdout), stderr: String(stderr), err }));
  });
}

export const delay = (ms) => new Promise((r) => setTimeout(r, ms));

export function round(v, d = 2) { return v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d; }

export function iso(t) { return new Date(t).toISOString(); }
