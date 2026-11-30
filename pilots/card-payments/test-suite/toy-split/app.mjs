// Toy-split app: stateless copies; all state in Redis, every change one Lua script (atomic).
// Payouts and blocks go out from an outbox in Redis that any copy may claim for a short lease.
import http from 'node:http';
import net from 'node:net';
import { randomUUID } from 'node:crypto';

const BANK = new URL(process.env.BANK_URL || 'http://127.0.0.1:9');
const RHOST = process.env.REDIS_HOST || 'redis';

// ---- a minimal Redis client (RESP2), reconnecting
let sock = null, buf = Buffer.alloc(0), queue = [], ready = false;
function connect() {
  sock = net.createConnection(6379, RHOST);
  sock.on('connect', () => { ready = true; });
  sock.on('data', (d) => { buf = Buffer.concat([buf, d]); for (;;) { const r = parse(buf, 0); if (!r) break; buf = buf.subarray(r[1]); const q = queue.shift(); if (q) (r[0] instanceof Error ? q.rej(r[0]) : q.res(r[0])); } });
  const down = () => { ready = false; for (const q of queue) q.rej(new Error('redis gone')); queue = []; buf = Buffer.alloc(0); setTimeout(connect, 200); };
  sock.on('error', () => {}); sock.on('close', down);
}
function parse(b, i) {
  if (i >= b.length) return null;
  const nl = b.indexOf('\r\n', i); if (nl < 0) return null;
  const t = String.fromCharCode(b[i]), line = b.toString('utf8', i + 1, nl);
  if (t === '+') return [line, nl + 2];
  if (t === '-') return [new Error(line), nl + 2];
  if (t === ':') return [Number(line), nl + 2];
  if (t === '$') { const n = Number(line); if (n < 0) return [null, nl + 2]; if (b.length < nl + 2 + n + 2) return null; return [b.toString('utf8', nl + 2, nl + 2 + n), nl + 4 + n]; }
  if (t === '*') { const n = Number(line); if (n < 0) return [null, nl + 2]; const out = []; let j = nl + 2; for (let k = 0; k < n; k++) { const r = parse(b, j); if (!r) return null; out.push(r[0]); j = r[1]; } return [out, j]; }
  return null;
}
function cmd(...args) {
  if (!ready) return Promise.reject(new Error('redis not ready'));
  return new Promise((res, rej) => {
    queue.push({ res, rej });
    let s = `*${args.length}\r\n`;
    for (const a of args) { const x = String(a); s += `$${Buffer.byteLength(x)}\r\n${x}\r\n`; }
    sock.write(s);
  });
}
connect();

// ---- scripts
const L = {
  card: `if redis.call('EXISTS', KEYS[1]) == 1 then return 200 end
redis.call('HSET', KEYS[1], 'limit', ARGV[1], 'available', ARGV[1], 'blocked', '0', 'vel', '0') return 201`,
  pay: `local p = redis.call('HMGET', KEYS[2], 'decision', 'reason')
if p[1] then return {p[1], p[2]} end
local cid, sid, amt, at = ARGV[1], ARGV[2], tonumber(ARGV[3]), tonumber(ARGV[4])
local c = redis.call('HMGET', KEYS[1], 'limit', 'available', 'blocked')
local dec, reason = 'approved', ''
if not c[1] then dec, reason = 'declined', 'unknown_card'
elseif c[3] == '1' then dec, reason = 'declined', 'blocked'
elseif redis.call('ZCOUNT', KEYS[1] .. ':ats', '(' .. (at - 60000), '+inf') >= 5 then dec, reason = 'declined', 'velocity'
elseif amt > tonumber(c[2]) then dec, reason = 'declined', 'insufficient_funds' end
if dec == 'approved' then
  redis.call('HINCRBY', KEYS[1], 'available', -amt)
  redis.call('ZADD', KEYS[1] .. ':ats', at, ARGV[6])
  redis.call('HINCRBY', 'shop:' .. sid, 'approved', amt)
elseif reason == 'velocity' then
  if redis.call('HINCRBY', KEYS[1], 'vel', 1) == 3 then
    redis.call('HSET', KEYS[1], 'blocked', '1')
    redis.call('HSET', 'block:' .. cid, 'blockId', ARGV[5])
    redis.call('ZADD', 'blockbox', 0, cid)
  end
end
redis.call('HSET', KEYS[2], 'decision', dec, 'reason', reason, 'state', dec, 'card', cid, 'shop', sid, 'amount', amt)
return {dec, reason}`,
  undo: `local p = redis.call('HMGET', KEYS[1], 'state', 'card', 'shop', 'amount')
if not p[1] then return 404 end
if p[1] == 'undone' then return 200 end
if p[1] ~= 'approved' then return 409 end
redis.call('HSET', KEYS[1], 'state', 'undone')
redis.call('HINCRBY', 'card:' .. p[2], 'available', p[4])
redis.call('HINCRBY', 'shop:' .. p[3], 'approved', -tonumber(p[4]))
return 200`,
  take: `local s = redis.call('HGET', KEYS[1], 'state')
if not s then return 404 end
if s == 'taken' or s == 'paid' then return 202 end
if s ~= 'approved' then return 409 end
redis.call('HSET', KEYS[1], 'state', 'taken', 'payoutId', ARGV[1])
redis.call('ZADD', 'outbox', 0, ARGV[2])
return 202`,
  claim: `local items = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, tonumber(ARGV[3]))
for _, it in ipairs(items) do redis.call('ZADD', KEYS[1], tonumber(ARGV[1]) + tonumber(ARGV[2]), it) end
return items`,
  paid: `local p = redis.call('HMGET', KEYS[1], 'state', 'shop', 'amount')
if p[1] == 'taken' then redis.call('HSET', KEYS[1], 'state', 'paid'); redis.call('HINCRBY', 'shop:' .. p[2], 'paid', p[3]) end
redis.call('ZREM', 'outbox', ARGV[1]) return 1`,
};
const SHA = {};
async function loadScripts() { for (const [k, v] of Object.entries(L)) SHA[k] = await cmd('SCRIPT', 'LOAD', v); }
async function run(name, keys, args) {
  try { return await cmd('EVALSHA', SHA[name], keys.length, ...keys, ...args); }
  catch (e) { if (/NOSCRIPT/.test(e.message)) { await loadScripts(); return cmd('EVALSHA', SHA[name], keys.length, ...keys, ...args); } throw e; }
}

// ---- bank pump: any copy claims due items for 10 s and sends them with the stored id
const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });
function post(path, body) {
  return new Promise((resolve) => {
    const data = JSON.stringify(body);
    const req = http.request({ host: BANK.hostname, port: BANK.port, path, method: 'POST', agent, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.setTimeout(5000, () => req.destroy());
    req.on('error', () => resolve(0));
    req.end(data);
  });
}
async function pump() {
  try {
    const now = Date.now();
    const pays = await run('claim', ['outbox'], [now, 10000, 100]);
    await Promise.all(pays.map(async (pid) => {
      const [payoutId, shop, amount] = await cmd('HMGET', `pay:${pid}`, 'payoutId', 'shop', 'amount');
      if (await post('/payouts', { payoutId, paymentId: pid, shopId: shop, amount: Number(amount) }) === 201) await run('paid', [`pay:${pid}`], [pid]);
    }));
    const cards = await run('claim', ['blockbox'], [now, 10000, 100]);
    await Promise.all(cards.map(async (cid) => {
      const blockId = await cmd('HGET', `block:${cid}`, 'blockId');
      if (await post('/blocks', { blockId, cardId: cid }) === 201) await cmd('ZREM', 'blockbox', cid);
    }));
  } catch { /* redis away: try again later */ }
  setTimeout(pump, 100);
}

// ---- routes
function send(res, code, obj) { const b = obj === undefined ? '' : JSON.stringify(obj); res.writeHead(code, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(b) }); res.end(b); }
async function route(req, res, body) {
  const parts = req.url.split('?')[0].split('/').filter(Boolean), m = req.method;
  if (parts[0] === 'healthz') { try { await cmd('PING'); return send(res, 200, {}); } catch { return send(res, 503, {}); } }
  if (parts[0] === 'cards' && parts.length === 2) {
    if (m === 'PUT') return send(res, await run('card', [`card:${parts[1]}`], [body.limit]), {});
    const c = await cmd('HMGET', `card:${parts[1]}`, 'limit', 'available', 'blocked');
    if (!c[0]) return send(res, 404, {});
    return send(res, 200, { limit: Number(c[0]), available: Number(c[1]), blocked: c[2] === '1' });
  }
  if (parts[0] === 'payments' && parts.length >= 2) {
    const id = parts[1];
    if (parts.length === 2 && m === 'PUT') {
      const [decision, reason] = await run('pay', [`card:${body.cardId}`, `pay:${id}`], [body.cardId, body.shopId, body.amount, body.at, randomUUID(), id]);
      return send(res, 200, { decision, reason: reason || null });
    }
    if (parts.length === 2 && m === 'GET') {
      const p = await cmd('HMGET', `pay:${id}`, 'decision', 'reason', 'state');
      if (!p[0]) return send(res, 404, {});
      return send(res, 200, { decision: p[0], reason: p[1] || null, state: p[2] });
    }
    if (parts[2] === 'undo' && m === 'POST') return send(res, await run('undo', [`pay:${id}`], []), {});
    if (parts[2] === 'take' && m === 'POST') return send(res, await run('take', [`pay:${id}`], [randomUUID(), id]), {});
  }
  if (parts[0] === 'shops' && parts.length === 2 && m === 'GET') {
    const s = await cmd('HMGET', `shop:${parts[1]}`, 'approved', 'paid');
    return send(res, 200, { approved: Number(s[0] ?? 0), paid: Number(s[1] ?? 0) });
  }
  send(res, 404, {});
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    let body = null;
    if (chunks.length) { try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { return send(res, 400, {}); } }
    route(req, res, body).catch(() => send(res, 503, {}));
  });
});
server.keepAliveTimeout = 65000;
(async function start() {
  for (;;) { try { await loadScripts(); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  server.listen(8080);
  pump();
})();
