// Calibration backend: answers every route at once with a fixed, well-formed body. Several processes.
import http from 'node:http';
import cluster from 'node:cluster';
if (cluster.isPrimary) { for (let i = 0; i < 4; i++) cluster.fork(); }
else {
  const J = (res, code, body) => { const b = JSON.stringify(body); res.writeHead(code, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(b) }); res.end(b); };
  const s = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const u = req.url;
      if (u.startsWith('/healthz')) return J(res, 200, {});
      if (u.startsWith('/cards/')) return req.method === 'PUT' ? J(res, 201, {}) : J(res, 200, { limit: 1, available: 1, blocked: false });
      if (u.startsWith('/shops/')) return J(res, 200, { approved: 0, paid: 0 });
      if (u.endsWith('/undo')) return J(res, 200, {});
      if (u.endsWith('/take')) return J(res, 202, {});
      if (u.startsWith('/payments/')) return req.method === 'PUT' ? J(res, 200, { decision: 'approved', reason: null }) : J(res, 200, { decision: 'approved', reason: null, state: 'approved' });
      J(res, 404, {});
    });
  });
  s.keepAliveTimeout = 65000;
  s.listen(8080);
}
