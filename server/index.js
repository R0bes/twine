'use strict';
/* Twine server: serves the client, a small JSON API for boards and invites,
   and keeps everyone on a board in sync over one WebSocket per browser. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Boards, Limiter } = require('./boards');
const { createMcp } = require('./mcp');
const { createLocal } = require('./local-buddy');
const { createOauth } = require('./oauth');
const { statistics } = require('./statistics');
const { attachRecording, sessions } = require('./live-recording');
const { transcription, active } = require('./transcription-api');
const { voicesView, voiceSample } = require('./voices');
const { createBoundaryReviewer } = require('./boundary-review');
const { createTitleSuggester } = require('./card-titles');
const { migrate } = require('./migrate');
const { openClip, sendClip } = require('./audio-playback');

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '127.0.0.1';
const DATA = path.resolve(process.env.TWINE_DATA || path.join(__dirname, '..', 'data'));
const CLIENT = path.resolve(__dirname, '..', 'client');
const TRUST_PROXY = process.env.TWINE_TRUST_PROXY === '1';

// Optional: without a model the proposals come from the segmentation rule alone.
const boundaryReviewer = process.env.TWINE_BOUNDARY_MODEL?.trim()
  ? createBoundaryReviewer({ model: process.env.TWINE_BOUNDARY_MODEL.trim(), paused: () => sessions.size > 0 })
  : null;
const titleSuggester = process.env.TWINE_TITLE_MODEL?.trim()
  ? createTitleSuggester({ model: process.env.TWINE_TITLE_MODEL.trim(), paused: () => sessions.size > 0 })
  : null;
// A board is opened only for the moment: it may be closed or deleted while a model or a recording is at work.
const withStore = id => run => {
  if (!boards.access.has(id)) return undefined;
  const { store } = boards.open(id);
  try { return run(store); } finally { boards.release(id); }
};
async function improveProposals(file, id) {
  await boundaryReviewer?.review(file, withStore(id)); // titles make sense only for the final cards
  await titleSuggester?.run(file, withStore(id));
}

fs.mkdirSync(DATA, { recursive: true });
const migrated = migrate(DATA);
if (migrated)
  console.log(`${migrated} Boards übernommen, die alten Dateien liegen in ${path.join(DATA, 'pre-rework')}`);
const boards = new Boards(DATA);

// behind a reverse proxy the client address is the last entry the proxy appended
const clientIp = req =>
  (TRUST_PROXY && (req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
const tokenOf = req => (/(?:^|;\s*)twine=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie || '') || [])[1] || '';
const cookie = (req, token) =>
  `twine=${token}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax` +
  (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');
// browsers send Origin on websockets and on every non-GET request
const sameOrigin = req => {
  try {
    return !req.headers.origin || new URL(req.headers.origin).host === req.headers.host;
  } catch (e) {
    return false;
  }
};

// The address of this Twine as the outside sees it. Behind a tunnel or proxy the browser speaks https, we do not.
const PUBLIC = (process.env.TWINE_URL || '').trim().replace(/\/+$/, '');
const originOf = req => {
  if (PUBLIC) return PUBLIC;
  const host = /^[A-Za-z0-9.:[\]-]+$/.test(req.headers.host || '') ? req.headers.host : `127.0.0.1:${PORT}`;
  return `${String(req.headers['x-forwarded-proto']).split(',')[0].trim() === 'https' ? 'https' : 'http'}://${host}`;
};
const readBody = req => max => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  req.on('data', c => {
    chunks.push(c);
    if ((size += c.length) > max) { req.destroy(); reject(new Error('too large')); }
  });
  req.on('end', () => resolve(Buffer.concat(chunks).toString()));
  req.on('error', reject);
});
const oauth = createOauth({ boards, dataDir: DATA, originOf, clientIp, tokenOf, Limiter });
const mcp = createMcp({ boards, originOf, clientIp, Limiter });
const local = createLocal({ boards, dataDir: DATA });

/* Trying a code takes a while, and all attempts take their turn one after the other: that, more than anything the
   page does, is what makes guessing slow. One attempt per address at a time, and only a short queue. */
const JOIN_DELAY = Number(process.env.TWINE_JOIN_DELAY || 2000);
const trying = new Set();
let joinFree = 0;
async function join(token, ip, body) {
  const busy = trying.has(ip) || joinFree - Date.now() > 10 * JOIN_DELAY;
  if (busy || boards.fails.full(ip) || boards.allFails.full('all')) return { status: 429, error: 'rate_limited' };
  trying.add(ip);
  joinFree = Math.max(Date.now(), joinFree) + JOIN_DELAY;
  try {
    await new Promise(r => setTimeout(r, joinFree - Date.now()));
    return boards.join(token, ip, body.icons, body.name, body.c);
  } finally {
    trying.delete(ip);
  }
}

async function api(req, res, url, body) {
  const token = tokenOf(req) || crypto.randomBytes(32).toString('base64url'),
    ip = clientIp(req),
    m = req.method;
  const [what, id, sub, iid] = url.pathname.slice(5).split('/');
  let out = { status: 404, error: 'not_found' };
  if (what === 'me' && m === 'GET') out = { status: 200, admin: boards.isAdmin(token), boards: boards.list(token) };
  else if (what === 'admin' && m === 'POST') out = boards.setAdmin(token, ip, String(body.password || ''));
  else if (what === 'admin' && m === 'DELETE') out = boards.setAdmin(token, ip, null);
  else if (what === 'join' && m === 'POST') out = await join(token, ip, body);
  else if (what === 'join' && m === 'GET') out = boards.joinState(url.searchParams.get('b'), token);
  else if (what === 'join' && m === 'DELETE') out = boards.cancelJoin(url.searchParams.get('b'), token);
  else if (what === 'import' && m === 'POST') out = boards.import(token, ip, body);
  else if (what === 'boards' && !id && m === 'POST') out = boards.create(token, ip);
  else if (what === 'boards' && sub === 'export' && m === 'GET') out = boards.export(id, token);
  else if (what === 'boards' && id && !sub && m === 'DELETE') out = boards.remove(id, token);
  else if (what === 'boards' && sub === 'seen' && m === 'POST') out = boards.seen(id, token);
  else if (what === 'boards' && sub === 'invites' && !iid && m === 'POST') out = boards.invite(id, token);
  else if (what === 'boards' && sub === 'invites' && iid && m === 'POST')
    out = boards.answer(id, token, iid, body.accept === true);
  else if (what === 'boards' && sub === 'invites' && iid && m === 'DELETE') out = boards.answer(id, token, iid, null);
  else if (what === 'boards' && sub === 'audio' && iid && ['GET', 'HEAD'].includes(m) &&
           url.pathname.split('/').length === 6) {
    const result = boards.buddy(id, token, (file, store) => openClip(file, store, id, iid));
    if (result?.fd !== undefined) return sendClip(req, res, result);
    out = result || { status: 404, error: 'audio_not_found' };
  }
  else if (what === 'boards' && sub === 'transcription' && !iid && ['GET', 'POST'].includes(m))
    out = await boards.buddy(id, token, (file, store) => {
      const actor = boards.seat(id, token);
      // Open boards poll this endpoint, so an interrupted review resumes here.
      if (m === 'GET') void improveProposals(file.replace(/\.buddy\.json$/, '.transcription.json'), id);
      const result = sessions.has(id) ? sessions.get(id).access(store, m, body, actor)
        : transcription(file, store, id, m, body, undefined, actor);
      return Promise.resolve(result).then(out => out.status === 200 ? { ...out, voices: voicesView(file) } : out);
    });
  else if (what === 'boards' && sub === 'voices' && !iid && ['POST', 'DELETE'].includes(m))
    out = await boards.buddy(id, token, file => sessions.has(id) ? { status: 409, error: 'recording_active' }
      : voiceSample(file, m, body, { exists: () => !!boards.seat(id, token) || boards.adminOf(id, token) }));
  else if (what === 'boards' && sub === 'buddy' && !iid && m === 'GET')
    out = boards.buddy(id, token, (file, store, b) => b.status(file));
  else if (what === 'boards' && sub === 'buddy' && iid === 'settings' && m === 'POST') {
    out = boards.buddy(id, token, (file, store, b) => b.changeSettings(file, body.settings, 'answered' in body ? body.answered : null));
    if (out.changed) boards.tell(id, { t: 'buddy', settings: true });
  }
  else if (what === 'boards' && sub === 'buddy' && iid === 'export' && ['GET', 'POST'].includes(m))
    out = boards.buddy(id, token, (file, store, b) => b.exportBoard(file, store, id, { origin: originOf(req),
      ...(m === 'POST' ? { refs: body.refs, task: body.task, context: body.context, hidden: body.hidden } : {}) }));
  else if (what === 'boards' && sub === 'buddy' && iid === 'import' && m === 'POST')
    out = boards.buddy(id, token, (file, store, b) =>
      b.importChanges(file, store, id, body.changes, body.apply === true, {
        ...(Array.isArray(body.only) ? { only: body.only.map(String) } : {}),
        ...('finish' in body ? { finish: body.finish === true } : {})
      })
    );
  else if (what === 'boards' && sub === 'buddy' && iid === 'proposals' && m === 'GET')
    out = boards.buddy(id, token, (file, store, b, a) => ({ ...a.list(file, store, id), steps: a.steps(file).steps }));
  else if (what === 'boards' && sub === 'buddy' && iid === 'proposals' && m === 'POST') {
    out = boards.buddy(id, token, (file, store, b, a) => a.submit(file, store, id, body.changes));
    if (out.status === 200) boards.tell(id, { t: 'buddy', proposals: true });
  }
  else if (what === 'boards' && sub === 'buddy' && iid === 'decide' && m === 'POST') {
    out = boards.buddy(id, token, (file, store, b, a) => a.decide(file, store, id, body.id, { accept: body.accept, reject: body.reject, close: body.close === true }));
    if (out.status === 200) boards.tell(id, { t: 'buddy', proposals: true });
  }
  else if (what === 'boards' && sub === 'buddy' && iid === 'link' && m === 'GET') out = { ...boards.linkView(id, token), url: originOf(req) + '/mcp' };
  else if (what === 'boards' && sub === 'buddy' && iid === 'link' && m === 'POST') out = { ...boards.changeLink(id, token, body), url: originOf(req) + '/mcp' };
  else if (what === 'boards' && sub === 'merge' && !iid && m === 'POST')
    out = boards.buddy(id, token, (file, store, b) => b.mergeCards(file, store, body.ids));
  else if (what === 'boards' && sub === 'statistics' && !iid && m === 'GET')
    out = boards.buddy(id, token, (file, store) => ({ status: 200, ...statistics(file, store, { sections: true }) }));
  else if (what === 'boards' && sub === 'buddy' && iid === 'history' && m === 'POST')
    out = boards.buddy(id, token, (file, store, b) => b.historyStep(file, store, body.id, body.action));
  else if (what === 'boards' && sub === 'buddy' && iid === 'undo' && m === 'POST')
    out = boards.buddy(id, token, (file, store, b) => b.undo(file, store));
  else if (what === 'boards' && sub === 'rounds' && !iid && m === 'POST')
    out = boards.buddy(id, token, (file, store, b) => b.addRound(file, body));
  else if (what === 'boards' && sub === 'rounds' && iid && m === 'POST')
    out = boards.buddy(id, token, (file, store, b) => b.changeRound(file, store, iid, body));
  else if (what === 'boards' && sub === 'rounds' && iid && m === 'DELETE')
    out = boards.buddy(id, token, (file, store, b) => b.removeRound(file, iid));
  // steps and proposals look different now, also for everybody else
  if (what === 'boards' && out?.status === 200 && m === 'POST' && (sub === 'merge' || (sub === 'buddy' && ['history', 'undo'].includes(iid)))) boards.tell(id, { t: 'buddy', proposals: true });
  const { status, ...json } = out;
  res.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    'set-cookie': cookie(req, token)
  });
  res.end(JSON.stringify(json));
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

// the request target comes from a stranger and need not be a URL
const urlOf = req => {
  try {
    return new URL(req.url, 'http://x');
  } catch (e) {
    return null;
  }
};

const server = http.createServer((req, res) => {
  const url = urlOf(req);
  if (!url) {
    res.writeHead(400);
    return res.end();
  }
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    return res.end('ok');
  }
  if (url.pathname === '/mcp' || url.pathname.startsWith('/oauth/') || url.pathname.startsWith('/.well-known/oauth-')) {
    const run = url.pathname === '/mcp' ? mcp : oauth;
    return void run(req, res, url, readBody(req)).then(done => {
      if (!done) { res.writeHead(404); res.end(); }
    }).catch(e => {
      console.error('buddy link', e.code || e.name);
      if (!res.headersSent) res.writeHead(400);
      res.end();
    });
  }
  if (url.pathname.startsWith('/local/'))
    return void local.handle(req, res, url, readBody(req)).catch(() => {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    });
  if (url.pathname.startsWith('/api/')) {
    if (!sameOrigin(req)) {
      res.writeHead(403);
      return res.end();
    }
    const large = /^\/api\/(import|boards\/[a-f0-9]+\/(rounds|transcription|voices|buddy\/(import|settings|proposals|decide|export)))$/.test(url.pathname),
      max = large ? 20e6 : 4096,
      chunks = [];
    let size = 0;
    req.on('data', c => {
      chunks.push(c);
      if ((size += c.length) > max) req.destroy();
    });
    return req.on('end', () => {
      const bad = e => {
        // a parse error quotes what was sent, and that may be a conversation
        console.error(e instanceof SyntaxError ? 'invalid JSON in ' + url.pathname : e);
        if (!res.headersSent) res.writeHead(400);
        res.end();
      };
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
        api(req, res, url, body && typeof body === 'object' ? body : {}).catch(bad);
      } catch (e) {
        bad(e);
      }
    });
  }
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
  if (url.pathname === '/' && !(url.searchParams.has('b') && url.searchParams.has('frame')))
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

const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
server.on('upgrade', (req, socket, head) => {
  const url = urlOf(req);
  if (!url || !sameOrigin(req)) return socket.destroy();
  if (url.pathname === '/ws/recording') {
    const id = url.searchParams.get('b'), token = tokenOf(req);
    if (!token || !boards.canAccess(id, token)) return socket.destroy();
    const config = boards.buddy(id, token, (file, store) => {
      const people = store.get('meta/people') || {};
      return { file: file.replace(/\.buddy\.json$/, '.transcription.json'),
        participants: { a: people.a?.n || 'A', b: people.b?.n || 'B' } };
    });
    if (!config.file || active.has(config.file)) return socket.destroy();
    return wss.handleUpgrade(req, socket, head, ws => attachRecording(ws, {
      ...config, boardId: id, withStore: withStore(id), authorized: () => boards.canAccess(id, token)
    }));
  }
  if (url.pathname !== '/ws') return socket.destroy();
  wss.handleUpgrade(req, socket, head, ws => {
    // invalid or oversized frames: ws closes the connection itself, but without a listener the error is fatal
    ws.on('error', () => {});
    boards.attach(url.searchParams.get('b'), tokenOf(req), ws);
  });
});

function shutdown() {
  local.leave();
  try {
    boards.persistAll();
  } catch (e) {
    console.error(e);
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.on('error', e => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.error(`Port ${PORT} ist belegt. Läuft Twine schon? (make tunnel-status zeigt eines, das mit dem Tunnel gestartet wurde)`);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  const host = ['0.0.0.0', '::', ''].includes(HOST) ? '127.0.0.1' : HOST.includes(':') ? `[${HOST}]` : HOST;
  try { local.announce(`http://${host}:${PORT}`); } catch (e) { console.error('make buddy ist nicht möglich:', e.code); }
  console.log(`Twine läuft auf http://${HOST}:${PORT}`);
});

