// HTTP client that records every try of every request: [sent, received, status, answer].
// status is the HTTP status, or 'T' (no answer within the try's time-out), 'E' (connection error),
// 'R' (connection reset on a reused keep-alive socket before any answer), 'X' (not sent: too many
// requests already outstanding to this build), 'B' (not sent: an earlier change on the card unanswered).
import http from 'node:http';
import { now, delay } from './util.mjs';

export const TRY_TIMEOUT_MS = 2000;

export class Client {
  constructor(port, opts = {}) {
    this.port = port;
    this.host = opts.host ?? '127.0.0.1';
    this.cap = opts.cap ?? 1500;
    this.inflight = 0;
    this.capHits = 0;
    this.agent = new http.Agent({ keepAlive: true, maxSockets: Infinity, maxFreeSockets: 2048, scheduling: 'fifo' });
    this.giveUp = false; // set at the end of a test: stop retrying
  }

  // One try. Never throws.
  once(method, path, body, timeoutMs = TRY_TIMEOUT_MS) {
    if (this.inflight >= this.cap) { this.capHits++; const t = now(); return Promise.resolve([t, t, 'X', null]); }
    this.inflight++;
    return new Promise((resolve) => {
      const data = body === undefined ? null : JSON.stringify(body);
      const headers = data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {};
      let done = false, sent = 0, gotResponse = false;
      const finish = (status, ans) => {
        if (done) return; done = true; this.inflight--; clearTimeout(timer);
        resolve([sent, now(), status, ans]);
      };
      const req = http.request({ host: this.host, port: this.port, method, path, headers, agent: this.agent }, (res) => {
        gotResponse = true;
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          let json = null;
          const txt = Buffer.concat(chunks).toString();
          if (txt.length) { try { json = JSON.parse(txt); } catch { json = { __unparsable: txt.slice(0, 200) }; } }
          finish(res.statusCode, json);
        });
        res.on('error', () => finish('E', null));
      });
      const timer = setTimeout(() => { finish('T', null); req.destroy(); }, timeoutMs);
      req.on('error', () => finish(!gotResponse && req.reusedSocket ? 'R' : 'E', null));
      sent = now();
      req.end(data);
    });
  }

  // A logical request: tried until `definitive(status, json)` returns an answer (not undefined), or
  // until the client gives up. Every try is pushed onto rec.tr. Returns the answer or undefined.
  async exec(rec, method, path, body, definitive) {
    let n = 0;
    for (;;) {
      const tr = await this.once(method, path, body);
      const ans = typeof tr[2] === 'number' ? definitive(tr[2], tr[3]) : undefined;
      tr[3] = ans === undefined ? null : ans;
      rec.tr.push(tr);
      if (ans !== undefined) return ans;
      if (this.giveUp) return undefined;
      const wait = tr[2] === 'R' ? 0 : Math.min(250 * 2 ** n, 2000);
      n++;
      if (wait) await delay(wait);
      if (this.giveUp) return undefined;
    }
  }
}

// What counts as the success answer of each route (anything else is "not known": try again).
export const DEF = {
  pay: (st, j) => {
    if (st !== 200) return undefined;
    if (!j || (j.decision !== 'approved' && j.decision !== 'declined')) return ['?', JSON.stringify(j)?.slice(0, 120) ?? null];
    return [j.decision, j.reason ?? null];
  },
  undo: (st) => (st === 200 || st === 409 ? st : undefined),
  take: (st) => (st === 202 || st === 409 ? st : undefined),
  putc: (st) => (st === 201 || st === 200 ? st : undefined),
};

// Answers of reads, compacted.
export function readAns(kind, st, j) {
  if (st !== 200 || !j) return null;
  if (kind === 'gc') return [j.limit, j.available, j.blocked];
  if (kind === 'gp') return [j.decision, j.reason ?? null, j.state];
  if (kind === 'gs') return [j.approved, j.paid];
  return null;
}
