// Local stand-in for Firebase login and Supabase, for tests only. Data goes through a real
// Postgres and PostgREST; login and file storage are imitated here.
import http from 'node:http';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const PORT = +process.env.PORT || 4173, REST = process.env.REST_URL || 'http://127.0.0.1:4301';
const SECRET = 'local-test-secret-local-test-secret';
const USERS = { 'ana@test.local': 'uid-ana' };
const emailOf = (uid) => Object.keys(USERS).find((k) => USERS[k] === uid);
const store = new Map();
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
function token(uid) {
  const now = Math.floor(Date.now() / 1000);
  const body = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/demo', aud: 'demo', sub: uid, user_id: uid, email: emailOf(uid), email_verified: false, iat: now, exp: now + 3600 });
  return body + '.' + crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
}
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const csp = JSON.parse(await readFile('firebase.json')).hosting.headers[0].headers[0].value
  .replace("connect-src", `connect-src 'self'`);
const rows = async (method, path, auth, body) => fetch(`${REST}/${path}`, { method, body: body && JSON.stringify(body),
  headers: { authorization: auth, 'content-type': 'application/json', 'accept-profile': 'storage', 'content-profile': 'storage', prefer: 'return=representation' } });

http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks), url = new URL(req.url, 'http://x'), p = url.pathname, auth = req.headers.authorization;
  const json = (s, o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  try {
    if (p.endsWith('accounts:signInWithPassword')) {
      const { email, password } = JSON.parse(body), uid = USERS[email];
      if (!uid || password !== 'test-pass') return json(400, { error: { code: 400, message: 'INVALID_LOGIN_CREDENTIALS' } });
      return json(200, { localId: uid, email, idToken: token(uid), refreshToken: uid, expiresIn: '3600' });
    }
    if (p.endsWith('accounts:signUp')) {
      const { email } = JSON.parse(body);
      if (USERS[email]) return json(400, { error: { code: 400, message: 'EMAIL_EXISTS' } });
      const uid = USERS[email] = 'uid-' + email.split('@')[0];
      return json(200, { localId: uid, email, idToken: token(uid), refreshToken: uid, expiresIn: '3600' });
    }
    if (p.endsWith('accounts:sendOobCode')) return json(200, {});
    if (p.endsWith('/token')) {
      const uid = new URLSearchParams(body.toString()).get('refresh_token');
      return json(200, { access_token: token(uid), id_token: token(uid), refresh_token: uid, user_id: uid, expires_in: '3600' });
    }
    if (p.endsWith('accounts:lookup')) {
      const uid = JSON.parse(Buffer.from(JSON.parse(body).idToken.split('.')[1], 'base64url')).sub;
      return json(200, { users: [{ localId: uid, email: emailOf(uid), providerUserInfo: [] }] });
    }
    if (p.startsWith('/rest/v1/')) {
      const h = { ...req.headers }; delete h.host; delete h.connection; delete h['content-length'];
      const r = await fetch(REST + p.slice(8) + url.search, { method: req.method, headers: h, body: body.length ? body : undefined });
      res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json',
        ...(r.headers.get('content-range') && { 'content-range': r.headers.get('content-range') }) });
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (p.startsWith('/storage/v1/object/')) {
      const name = decodeURIComponent(p.split('/').pop());
      if (req.method === 'POST') {
        const r = await rows('POST', 'objects', auth, { bucket_id: 'patient-files', name });
        if (!r.ok) return json(400, { statusCode: '403', message: 'new row violates row-level security policy' });
        const form = await new Response(body, { headers: { 'content-type': req.headers['content-type'] } }).formData();
        const file = [...form.values()].find((v) => typeof v !== 'string');
        store.set(name, { type: file.type, data: Buffer.from(await file.arrayBuffer()) });
        return json(200, { Key: 'patient-files/' + name, Id: 'x' });
      }
      if (req.method === 'DELETE') {
        const names = JSON.parse(body).prefixes;
        const r = await rows('DELETE', `objects?name=in.(${names.join(',')})`, auth);
        const gone = await r.json(); gone.forEach((g) => store.delete(g.name));
        return json(200, gone);
      }
      const seen = await (await rows('GET', `objects?name=eq.${name}`, auth)).json();
      if (!seen.length) return json(400, { statusCode: '404', message: 'Object not found' });
      const f = store.get(name); res.writeHead(200, { 'content-type': f.type }); return res.end(f.data);
    }
    if (p === '/js/config.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      return res.end(`export default { supabaseUrl: location.origin, supabaseKey: 'local', firebase: { apiKey: 'local', authDomain: 'local', projectId: 'demo', appId: 'local' }, googleClientId: 'local', driveEmail: 'clinic@test.local', idleMinutes: 30 };`);
    }
    const file = join('public', normalize(p === '/' ? '/index.html' : p));
    res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream', 'content-security-policy': csp });
    const data = await readFile(file);
    res.end(file.endsWith('index.html') ? String(data).replace('connect-src', "connect-src 'self'") : data);
  } catch (e) { if (!res.headersSent) json(e.code === 'ENOENT' ? 404 : 500, { message: String(e) }); else res.end(); }
}).listen(PORT, '127.0.0.1', () => console.log('http://127.0.0.1:' + PORT));
