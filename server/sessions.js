'use strict';
/* Self-service sessions: every session has its own Store + Hub, addressed by a random key.
   Temporary sessions can be created by anyone and are deleted after a while without visitors.
   Permanent ("keep") sessions need the admin password and are never deleted automatically.
   Files are named after the hash of the key, so the data directory does not contain valid links. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Store } = require('./store');
const { Hub } = require('./hub');

const MB = 1024 * 1024;
const HOUR = 3600e3;
const KINDS = ['temp', 'keep'];
const sha = s => crypto.createHash('sha256').update(String(s)).digest();

class Sessions {
  constructor(dir, env = process.env) {
    const num = (k, d) => Number(env[k]) || d;
    this.dir = dir;
    this.admin = env.TWINE_ADMIN || '';
    this.ttl = num('TWINE_TTL_DAYS', 7) * 24 * HOUR;
    this.maxTemp = num('TWINE_MAX_SESSIONS', 200);
    this.maxBytes = { temp: num('TWINE_MAX_MB', 2) * MB, keep: 50 * MB };
    this.perHour = num('TWINE_CREATE_PER_HOUR', 10);
    this.hits = new Map(); // ip -> timestamps of recent create attempts
    this.live = new Map(); // file -> { store, hub }, only while someone is connected
    for (const k of KINDS) fs.mkdirSync(path.join(dir, k), { recursive: true });
    this.sweep();
    setInterval(() => this.sweep(), HOUR).unref();
  }

  file(kind, key) {
    return path.join(this.dir, kind, sha(key).toString('hex') + '.json');
  }

  create(ip, password) {
    const now = Date.now();
    const recent = (this.hits.get(ip) || []).filter(t => now - t < HOUR);
    if (recent.length >= this.perHour) return { status: 429, error: 'rate_limited' };
    this.hits.set(ip, [...recent, now]);
    let kind = 'temp';
    if (password) {
      if (!this.admin || !crypto.timingSafeEqual(sha(password), sha(this.admin)))
        return { status: 403, error: 'wrong_password' };
      kind = 'keep';
    } else {
      this.sweep();
      if (fs.readdirSync(path.join(this.dir, 'temp')).length >= this.maxTemp) return { status: 503, error: 'full' };
    }
    const key = crypto.randomBytes(16).toString('base64url');
    new Store(this.file(kind, key)).persist();
    return { status: 201, key, kind };
  }

  // connect a websocket to the session with this key; false if there is none
  attach(key, ws) {
    for (const kind of KINDS) {
      const f = this.file(kind, key);
      if (!fs.existsSync(f)) continue;
      let s = this.live.get(f);
      if (!s) {
        const store = new Store(f, { maxBytes: this.maxBytes[kind] });
        this.live.set(f, (s = { store, hub: new Hub(store) }));
      }
      if (s.hub.clients.size >= 20) {
        ws.close(4002, 'session full');
        return true;
      }
      const now = new Date();
      fs.utimesSync(f, now, now);
      s.hub.attach(ws);
      ws.on('close', () => {
        if (s.hub.clients.size) return;
        s.store.persist();
        this.live.delete(f);
      });
      return true;
    }
    return false;
  }

  sweep() {
    const now = Date.now();
    for (const [ip, t] of this.hits) if (now - t[t.length - 1] > HOUR) this.hits.delete(ip);
    const dir = path.join(this.dir, 'temp');
    for (const n of fs.readdirSync(dir)) {
      const f = path.join(dir, n);
      if (!this.live.has(f) && now - fs.statSync(f).mtimeMs > this.ttl) fs.rmSync(f);
    }
  }

  persistAll() {
    for (const s of this.live.values()) s.store.persist();
  }
}

module.exports = { Sessions };
