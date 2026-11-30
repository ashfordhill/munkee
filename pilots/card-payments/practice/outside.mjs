#!/usr/bin/env node
// A practice stand-in for the bank, for trying a build against. It answers at once and never fails.
// The real one is slow, fails and goes away. usage: node practice/outside.mjs <port>
//   POST /payouts, POST /blocks -> 201 (the same body twice is answered the same way)
//   GET  /seen                  -> everything received so far, oldest first
//   DELETE /seen                -> forget it
import { createServer } from "node:http";
const port = Number(process.argv[2] ?? 9000); let seen = [];
createServer((req, res) => {
  const chunks = []; req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const send = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.method === "GET" && req.url === "/seen") return send(200, seen);
    if (req.method === "DELETE" && req.url === "/seen") { seen = []; return send(200, {}); }
    if (req.method !== "POST" || (req.url !== "/payouts" && req.url !== "/blocks")) return send(404, {});
    let body = null; try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch {}
    seen.push({ at: Date.now(), path: req.url, body });
    send(201, {});
  });
}).listen(port, "0.0.0.0", () => console.log(`practice bank on ${port}`));
