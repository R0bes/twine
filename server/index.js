'use strict';
/* Twine server: serves the client and keeps everyone in sync over one WebSocket per browser.
   Access is protected by an invite key that is part of the link (?k=…). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Store } = require('./store');
const { Hub } = require('./hub');
const { Sessions } = require('./sessions');

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '127.0.0.1';
const DATA = path.resolve(process.env.TWINE_DATA || path.join(__dirname, '..', 'data'));
const CLIENT = path.resolve(__dirname, '..', 'client');

const KEY = process.env.TWINE_KEY || loadKey();
function loadKey() {
  const f = path.join(DATA, 'invite-key');
  try {
    return fs.readFileSync(f, 'utf8').trim();
  } catch (e) {}
  const k = crypto.randomBytes(12).toString('base64url');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(f, k + '\n', { mode: 0o600 });
  return k;
}
const keyOk = k =>
  typeof k === 'string' && k.length === KEY.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(KEY));

// TWINE_SESSIONS=1: visitors get a start page where they can create their own sessions
const sessions = process.env.TWINE_SESSIONS === '1' ? new Sessions(path.join(DATA, 'sessions')) : null;
// behind a reverse proxy the client address is the last entry the proxy appended
const clientIp = req =>
  (process.env.TWINE_TRUST_PROXY === '1' && (req.headers['x-forwarded-for'] || '').split(',').pop().trim()) ||
  req.socket.remoteAddress;

function createSession(req, res) {
  let body = '';
  req.on('data', c => {
    body += c;
    if (body.length > 4096) req.destroy();
  });
  req.on('end', () => {
    let out;
    try {
      out = sessions.create(clientIp(req), String(JSON.parse(body || '{}').password || ''));
    } catch (e) {
      console.error(e);
      out = { status: 400, error: 'failed' };
    }
    const { status, ...json } = out;
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(json));
  });
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.png': 'image/png'
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    return res.end('ok');
  }
  if (sessions && url.pathname === '/api/sessions' && req.method === 'POST') return createSession(req, res);
  let rel;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch (e) {
    res.writeHead(400);
    return res.end();
  }
  let file = path.normalize(path.join(CLIENT, rel));
  if (file !== CLIENT && !file.startsWith(CLIENT + path.sep)) {
    res.writeHead(403);
    return res.end();
  }
  if (url.pathname === '/' || url.pathname.endsWith('/')) file = path.join(file, 'index.html');
  if (sessions && url.pathname === '/' && !url.searchParams.has('s') && !url.searchParams.has('k'))
    file = path.join(CLIENT, 'start.html');
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404);
      return res.end('not found');
    }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer'
    });
    res.end(buf);
  });
});

const store = new Store(path.join(DATA, 'twine.json'));
const hub = new Hub(store);
const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, ws => {
    const k = url.searchParams.get('k') || '';
    if (keyOk(k)) return hub.attach(ws);
    if (sessions && k && sessions.attach(k, ws)) return;
    ws.close(4001, 'invalid key');
  });
});

function shutdown() {
  try {
    store.persist();
    if (sessions) sessions.persistAll();
  } catch (e) {
    console.error(e);
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`Twine läuft auf http://${HOST}:${PORT}`);
  console.log(`Einladungslink: http://${HOST}:${PORT}/?k=${KEY}`);
  console.log('Über einen Tunnel ersetzt du nur den Host-Teil, ?k=… bleibt gleich.');
});
