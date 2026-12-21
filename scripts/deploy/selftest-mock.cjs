// Stand-ins for the auth Worker (8801), database API (8802) and media Worker (8803),
// for scripts/deploy/selftest.sh. MODE=leak: the database hands out rows to anyone.
const http = require('http');
const app = 'http://127.0.0.1:8800';
const mode = process.env.MODE || 'good';
const send = (res, code, body, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...h }); res.end(body ? JSON.stringify(body) : undefined); };
http.createServer((q, r) => {
  const o = q.headers.origin;
  if (q.method === 'OPTIONS') return o === app ? send(r, 204, null, { 'Access-Control-Allow-Origin': o }) : send(r, 403);
  if (q.url === '/api/auth/ok') return send(r, 200, { ok: true });
  if (q.url === '/api/auth/jwks') return send(r, 200, { keys: [{ kty: 'EC', crv: 'P-256', x: 'a', y: 'b', kid: 'k' }] });
  send(r, 404);
}).listen(8801);
http.createServer((q, r) => send(r, 200, mode === 'leak' ? [{ id: 'x' }] : [])).listen(8802);
http.createServer((q, r) => {
  const o = q.headers.origin;
  if (q.method === 'OPTIONS') return o === app ? send(r, 204, null, { 'Access-Control-Allow-Origin': o }) : send(r, 403);
  if (q.url === '/sign') return send(r, 401, { error: 'Sila log masuk.' });
  send(r, 404);
}).listen(8803);
