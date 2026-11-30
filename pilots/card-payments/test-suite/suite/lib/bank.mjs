// The bank stand-in, a child process listening on 0.0.0.0:<BANK_PORT>.
// Modes (set by the suite): ok (answer at once), slow (answer after slowMs), fail5 (every fifth call
// answered 500, not done), hang5 (every fifth call done but never answered), away (not listening).
// Every call is written to the ledger with its times and outcome.
import http from 'node:http';
import fs from 'node:fs';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { now } from './util.mjs';

const PORT = Number(process.env.BANK_PORT);
let mode = 'ok', slowMs = 3000, modeSince = now();
let calls = []; // [tRecv, tAnswer|null, path, key, ref, shop, amount, outcome, delivered, mode]
const counters = { '/payouts': 0, '/blocks': 0 };
const hanging = new Set();
const sockets = new Set();
let server = null;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const elDelay = monitorEventLoopDelay({ resolution: 5 }); elDelay.enable();
let cpuSamples = [], lastCpu = process.cpuUsage(), lastT = now();
setInterval(() => {
  const c = process.cpuUsage(), t = now();
  cpuSamples.push([t, (c.user - lastCpu.user + c.system - lastCpu.system) / 1000 / (t - lastT), elDelay.percentile(99) / 1e6]);
  elDelay.reset(); lastCpu = c; lastT = t;
}, 1000).unref();

function handle(req, res) {
  const tRecv = now();
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const path = req.url.split('?')[0];
    let body = null;
    try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { /* malformed */ }
    if (req.method !== 'POST' || (path !== '/payouts' && path !== '/blocks')) { res.writeHead(404).end(); return; }
    const isPay = path === '/payouts';
    const key = body && (isPay ? body.payoutId : body.blockId);
    const ref = body && (isPay ? body.paymentId : body.cardId);
    const ok = body && typeof key === 'string' && UUID.test(key) && typeof ref === 'string' &&
      (!isPay || (typeof body.shopId === 'string' && Number.isInteger(body.amount) && body.amount > 0));
    const rec = [tRecv, null, path, key ?? null, ref ?? null, isPay ? body?.shopId ?? null : null, isPay ? body?.amount ?? null : null, null, false, mode];
    calls.push(rec);
    if (!ok) { rec[7] = 'bad'; rec[1] = now(); res.writeHead(400).end(); return; }
    const n = ++counters[path];
    const fifth = n % 5 === 0;
    const answer201 = () => {
      rec[7] = '201';
      res.on('finish', () => { rec[8] = true; });
      rec[1] = now();
      res.writeHead(201, { 'content-type': 'application/json' }).end('{}');
    };
    if (mode === 'fail5' && fifth) { rec[7] = '500'; rec[1] = now(); res.writeHead(500).end(); return; }
    if (mode === 'hang5' && fifth) {
      rec[7] = 'hang'; // done, never answered
      hanging.add(res);
      setTimeout(() => { if (hanging.delete(res)) res.destroy(); }, 120000).unref();
      return;
    }
    if (mode === 'slow') { const t = setTimeout(() => { if (!res.destroyed) answer201(); else rec[7] = 'gone'; }, slowMs); res.on('close', () => { if (!rec[7]) { clearTimeout(t); rec[7] = 'gone'; } }); return; }
    answer201();
  });
}

function listen() {
  return new Promise((resolve, reject) => {
    server = http.createServer({ keepAlive: true }, handle);
    server.keepAliveTimeout = 30000;
    server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
    server.once('error', reject);
    server.listen(PORT, '0.0.0.0', () => resolve());
  });
}

async function setMode(m, ms) {
  if (m === mode && ms === slowMs) return;
  if (mode === 'away' && m !== 'away') await listen();
  if (m === 'away') {
    await new Promise((r) => { server.close(() => r()); for (const s of sockets) s.destroy(); });
  }
  if (mode === 'hang5' && m !== 'hang5') { /* calls already hanging stay unanswered until destroyed */ }
  mode = m; slowMs = ms ?? slowMs; modeSince = now();
}

process.on('message', async (msg) => {
  try {
    if (msg.cmd === 'mode') { await setMode(msg.mode, msg.slowMs); process.send({ id: msg.id, ok: true, res: { mode, since: modeSince } }); }
    else if (msg.cmd === 'reset') {
      await setMode('ok');
      for (const r of hanging) r.destroy(); hanging.clear();
      calls = []; cpuSamples = []; counters['/payouts'] = 0; counters['/blocks'] = 0;
      process.send({ id: msg.id, ok: true });
    } else if (msg.cmd === 'paidSet') {
      // payment ids (and card ids for blocks) that have a 201 so far
      const s = new Set();
      for (const c of calls) if (c[7] === '201') s.add(c[2] + ' ' + c[4]);
      process.send({ id: msg.id, ok: true, res: [...s] });
    } else if (msg.cmd === 'dump') {
      fs.writeFileSync(msg.file, JSON.stringify({ calls, cpu: cpuSamples }));
      process.send({ id: msg.id, ok: true, res: calls.length });
    } else if (msg.cmd === 'exit') process.exit(0);
  } catch (e) { process.send({ id: msg.id, ok: false, err: String(e?.stack ?? e) }); }
});

listen().then(() => process.send({ ready: true }), (e) => { process.send({ ready: false, err: String(e) }); process.exit(1); });
