// Calibration front door written in Node: passes every request on to the backend, nothing more.
import http from 'node:http';
const agent = new http.Agent({ keepAlive: true, maxSockets: 256 });
const s = http.createServer((req, res) => {
  const up = http.request({ host: 'backend', port: 8080, method: req.method, path: req.url, headers: req.headers, agent }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(up);
});
s.keepAliveTimeout = 65000;
s.listen(8080);
