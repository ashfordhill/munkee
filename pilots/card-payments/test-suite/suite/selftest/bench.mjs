// Generator cost bench: open-loop requests from one Client to a local echo server; prints CPU ms per request.
import http from 'node:http';
import { Client, DEF } from '../lib/client.mjs';
import { now } from '../lib/util.mjs';
const PORT = 8810, RATE = Number(process.argv[2] ?? 300), SECS = 5;
const srv = http.createServer((req, res) => { req.resume(); req.on('end', () => { const b = '{"decision":"approved","reason":null}'; res.writeHead(200, { 'content-type': 'application/json', 'content-length': b.length }); res.end(b); }); });
srv.keepAliveTimeout = 65000;
await new Promise((r) => srv.listen(PORT, '127.0.0.1', r));
const c = new Client(PORT);
const recs = [];
const c0 = process.cpuUsage(), t0 = now();
let n = 0;
await new Promise((done) => {
  const tick = () => {
    const due = Math.floor(((now() - t0) * RATE) / 1000);
    while (n < due && n < RATE * SECS) { const rec = { k: 'pay', tr: [] }; recs.push(rec); c.exec(rec, 'PUT', `/payments/${n}`, { cardId: 'x', shopId: 'y', amount: 1, at: n }, DEF.pay); n++; }
    if (n >= RATE * SECS) return setTimeout(done, 500);
    setTimeout(tick, 1);
  };
  tick();
});
const cu = process.cpuUsage(c0);
console.log(`rate ${RATE}/s: ${n} requests, CPU ms per request: user ${(cu.user / 1000 / n).toFixed(3)} system ${(cu.system / 1000 / n).toFixed(3)} (client and server in one process)`);
srv.close(); process.exit(0);
