'use strict';
/* `make buddy` and `make tunnel-start`: the console of this machine gets access to a board, without anybody copying a key.

   The server leaves its address and a random key for this run in <data>/local.json, readable only by its own user:
   whoever can read that file can read the boards as well. Requests that came through a proxy or from a web page are
   refused in any case. The access ends with the chat or the tunnel. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = 'local.json';
const HOURS = 24; // in case the console is killed and cannot give the access back
const LOOPBACK = /^(::ffff:)?127\.|^::1$/;
const FORWARDED = ['x-forwarded-for', 'x-forwarded-proto', 'x-real-ip', 'forwarded', 'via', 'cf-connecting-ip', 'cf-ray'];

function createLocal({ boards, dataDir }) {
  const file = path.join(dataDir, FILE), key = crypto.randomBytes(32).toString('base64url');
  const allowed = req => {
    const from = req.socket.remoteAddress || '', given = Buffer.from(String(req.headers['x-twine-local'] || '')), want = Buffer.from(key);
    return (LOOPBACK.test(from) || from === req.socket.localAddress) && !req.headers.origin && !FORWARDED.some(h => h in req.headers) &&
      given.length === want.length && crypto.timingSafeEqual(given, want);
  };
  return {
    announce(url) {
      fs.rmSync(file, { force: true });
      fs.writeFileSync(file, JSON.stringify({ url, key, pid: process.pid }), { mode: 0o600 });
    },
    leave() {
      try { if (JSON.parse(fs.readFileSync(file, 'utf8')).key === key) fs.rmSync(file); } catch (e) {}
    },
    async handle(req, res, url, readBody) {
      const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
      if (req.method !== 'POST' || !allowed(req)) return send(404, { error: 'not_found' });
      const body = JSON.parse((await readBody(4096)) || '{}');
      if (url.pathname === '/local/boards') return send(200, { boards: boards.openBoards() });
      if (url.pathname === '/local/open') return send(...boards.openLocal(String(body.board || ''), body.tunnel ? { name: String(body.tunnel).slice(0, 60), token: String(body.token || '') } : { ttl: HOURS * 3600e3 }));
      if (url.pathname === '/local/status') return send(200, { boards: boards.localBoards(String(body.token || '')) });
      if (url.pathname === '/local/close') return send(200, { closed: boards.closeLocal(String(body.token || '')) });
      return send(404, { error: 'not_found' });
    }
  };
}

module.exports = { createLocal, FILE };
