'use strict';
/* Boards and who may open them.

   <dir>/<kind>/<id>.json         content (one Store per board), its mtime is the time of the last visit
   <dir>/<kind>/<id>.access.json  seats and invites; never reachable through the websocket

   A browser is identified by a random token in an HttpOnly cookie; only hashes of tokens are stored.
   Seat "a" is the owner, seat "b" the second person. A seat can hold several browsers. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Store } = require('./store');
const { upgradeItem } = require('./meta-objects');
const { Hub } = require('./hub');
const buddy = require('./buddy');
const answers = require('./buddy-answers');

const MB = 1024 * 1024;
const MIN = 60e3;
const HOUR = 3600e3;
const MAX_GRANTS = 20;
const KINDS = ['temp', 'keep'];
// an invite code is one icon from each column of a 5 x 5 grid; icons are numbered row by row
const INVITE = { columns: 5, rows: 5, ttl: 3 * MIN };
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const rnd = () => crypto.randomBytes(8).toString('hex');
const fail = (status, error) => ({ status, error });

class Limiter {
  constructor(max, window) {
    Object.assign(this, { max, window, hits: new Map() });
  }
  recent(k) {
    const now = Date.now(),
      t = (this.hits.get(k) || []).filter(x => now - x < this.window);
    if (t.length) this.hits.set(k, t);
    else this.hits.delete(k);
    return t;
  }
  full(k) {
    return this.recent(k).length >= this.max;
  }
  hit(k) {
    this.hits.set(k, [...this.recent(k), Date.now()]);
  }
}

const writable = id => (op, p) =>
  p === 'boards/' + id ? op !== 'delete' : p === 'meta/people' || /^items\/[A-Za-z0-9_-]+$/.test(p);

class Boards {
  constructor(data, env = process.env) {
    const num = (k, d) => Number(env[k]) || d;
    this.data = data;
    this.dir = path.join(data, 'boards');
    this.admin = env.TWINE_ADMIN || '';
    this.ttl = num('TWINE_TTL_DAYS', 7) * 24 * HOUR;
    this.maxTemp = num('TWINE_MAX_BOARDS', 200);
    this.maxBytes = { temp: num('TWINE_MAX_MB', 2) * MB, keep: 50 * MB };
    this.creates = new Limiter(num('TWINE_CREATE_PER_HOUR', 10), HOUR);
    this.fails = new Limiter(8, 15 * MIN);
    this.allFails = new Limiter(300, HOUR);
    // separate and a bit wider: the password field tries to unlock while typing, so every pause is an attempt
    this.adminFails = new Limiter(30, 15 * MIN);
    this.pairing = new Map(); // code -> { id, exp }, only in memory
    this.live = new Map(); // id -> { store, hub }, only while someone is connected
    this.access = new Map(); // id -> { kind, members:{hash:seat}, invites:[], joined:[] }
    for (const kind of KINDS) {
      fs.mkdirSync(path.join(this.dir, kind), { recursive: true });
      for (const n of fs.readdirSync(path.join(this.dir, kind))) {
        const m = /^([a-f0-9]+)\.json$/.exec(n);
        if (!m) continue;
        let a = {};
        try {
          a = JSON.parse(fs.readFileSync(this.file(kind, m[1], '.access.json'), 'utf8'));
        } catch (e) {
          if (e.code !== 'ENOENT') throw e;
        }
        this.access.set(m[1], { members: {}, invites: [], joined: [], ...a, kind });
      }
    }
    try {
      this.admins = JSON.parse(fs.readFileSync(path.join(data, 'admins.json'), 'utf8'));
    } catch (e) {
      this.admins = {};
    }
    this.sweep();
    setInterval(() => this.sweep(), 10 * MIN).unref();
  }

  file(kind, id, ext = '.json') {
    return path.join(this.dir, kind, id + ext);
  }
  save(id) {
    const { kind, ...a } = this.access.get(id),
      f = this.file(kind, id, '.access.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify(a), { mode: 0o600 });
    fs.renameSync(f + '.tmp', f);
  }

  // unlocked browsers stay unlocked until they lock again or the password changes
  isAdmin(token) {
    return !!this.admin && this.admins[sha(token)] === sha(this.admin);
  }
  setAdmin(token, ip, password) {
    if (password === null) delete this.admins[sha(token)];
    else {
      if (this.adminFails.full(ip)) return fail(429, 'rate_limited');
      if (!this.admin || sha(password) !== sha(this.admin)) {
        this.adminFails.hit(ip);
        return fail(403, 'wrong_password');
      }
      this.admins[sha(token)] = sha(this.admin);
    }
    fs.writeFileSync(path.join(this.data, 'admins.json'), JSON.stringify(this.admins), { mode: 0o600 });
    if (password === null)
      for (const s of this.live.values())
        for (const c of s.hub.clients) if (c.token === token && !this.seat(s.id, token)) c.ws.close(4001);
    return { status: 200 };
  }

  seat(id, token) {
    const a = this.access.get(id);
    return (a && a.members[sha(token)]) || null;
  }

  canAccess(id, token) {
    return !!this.seat(id, token) || this.adminOf(id, token);
  }

  list(token) {
    const admin = this.isAdmin(token),
      out = [];
    for (const [id, a] of this.access) {
      const seat = this.seat(id, token);
      if (!seat && !(admin && a.kind === 'keep')) continue;
      let doc = null;
      const s = this.live.get(id);
      if (s) doc = s.store.get('boards/' + id);
      else
        try {
          doc = JSON.parse(fs.readFileSync(this.file(a.kind, id), 'utf8')).docs['boards/' + id];
        } catch (e) {}
      out.push({ id, kind: a.kind, seat, title: (doc && doc.title) || '', ts: (doc && doc.ts) || 0 });
    }
    return out.sort((x, y) => y.ts - x.ts);
  }

  create(token, ip) {
    const kind = this.isAdmin(token) ? 'keep' : 'temp';
    if (kind === 'temp') {
      if (this.creates.full(ip)) return fail(429, 'rate_limited');
      this.creates.hit(ip);
      this.sweep();
      if ([...this.access.values()].filter(a => a.kind === 'temp').length >= this.maxTemp) return fail(503, 'full');
    }
    const id = rnd(),
      store = new Store(this.file(kind, id));
    store.docs.set('boards/' + id, { title: 'Board', date: new Date().toISOString().slice(0, 10), ts: Date.now() });
    store.persist();
    this.access.set(id, { kind, members: { [sha(token)]: 'a' }, invites: [], joined: [] });
    this.save(id);
    return { status: 201, id };
  }

  export(id, token) {
    if (!this.seat(id, token) && !this.adminOf(id, token)) return fail(404, 'not_found');
    const { store } = this.open(id),
      { title = '', date = '' } = store.get('boards/' + id) || {};
    const out = {
      format: 'timeline-whiteboard',
      version: 3,
      exportedAt: new Date().toISOString(),
      board: { id, title, date },
      people: store.get('meta/people') || {},
      items: store.query('items').map(({ id, data: { bid, ...rest } }) => ({ id, ...rest }))
    };
    this.release(id);
    return { status: 200, ...out };
  }

  // rounds and the Buddy exchange of one board; `run` gets the board's file and store
  buddy(id, token, run) {
    if (!this.seat(id, token) && !this.adminOf(id, token)) return fail(404, 'not_found');
    const { store } = this.open(id);
    try {
      return run(this.file(this.access.get(id).kind, id, '.buddy.json'), store, buddy, answers);
    } finally {
      this.release(id);
    }
  }

  /* The direct Buddy connection of a board, off unless somebody turns it on. It lives with the seats, out of reach of
     the websocket, of exports and of Buddy itself:
     buddy: { on, mode:'read'|'propose'|'direct', grants:[{ id, name, kind:'token'|'oauth', hash, write, made, used,
              exp?, refresh?, prev?, client? }] }
     The mode is the most that any connection may do; a grant without `write` only reads. */
  linkOf(id) {
    return { on: false, mode: 'propose', grants: [], ...this.access.get(id)?.buddy };
  }
  linkView(id, token) {
    if (!this.canAccess(id, token)) return fail(404, 'not_found');
    const { on, mode, grants } = this.linkOf(id);
    return { status: 200, on, mode, grants: grants.map(({ id, name, kind, write, made, used }) => ({ id, name, kind, write, made, used })) };
  }
  changeLink(id, token, body) {
    if (!this.canAccess(id, token)) return fail(404, 'not_found');
    const link = this.linkOf(id), extra = {};
    link.grants = [...link.grants];
    if (body.action === 'set') {
      if (typeof body.on === 'boolean') link.on = body.on;
      if (['read', 'propose', 'direct'].includes(body.mode)) link.mode = body.mode;
    } else if (body.action === 'token') {
      if (!link.on) return fail(409, 'link_off');
      if (link.grants.length >= MAX_GRANTS) return fail(409, 'too_many');
      extra.token = 'twb_' + crypto.randomBytes(32).toString('base64url');
      link.grants.push({ id: rnd(), name: String(body.name || 'Zugang').trim().slice(0, 60) || 'Zugang', kind: 'token', hash: sha(extra.token), write: body.write === true, made: Date.now(), used: 0 });
    } else if (body.action === 'revoke') link.grants = link.grants.filter(g => g.id !== body.grant);
    else if (body.action === 'code') {
      if (!link.on) return fail(409, 'link_off');
      const code = Array.from({ length: 8 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[crypto.randomInt(32)]).join('');
      for (const [c, p] of this.pairing) if (p.id === id || p.exp < Date.now()) this.pairing.delete(c);
      this.pairing.set(code, { id, exp: Date.now() + 10 * MIN });
      extra.code = code;
      extra.exp = Date.now() + 10 * MIN;
    } else return fail(400, 'invalid');
    this.access.get(id).buddy = link;
    this.save(id);
    this.tell(id, { t: 'buddy', link: true });
    return { ...this.linkView(id, token), ...extra };
  }
  anyLink() {
    return [...this.access.values()].some(a => a.buddy?.on);
  }
  // a code from the workspace stands in for the cookie where the browser has none, e.g. behind a tunnel; once only
  usePairing(code, ip) {
    if (this.fails.full(ip) || this.allFails.full('all')) return null;
    const key = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), p = this.pairing.get(key);
    this.pairing.delete(key);
    if (p && p.exp > Date.now() && this.access.get(p.id)?.buddy?.on) return p.id;
    this.fails.hit(ip);
    this.allFails.hit('all');
    return null;
  }
  addGrants(ids, grant) {
    for (const id of ids) {
      const link = this.linkOf(id);
      if (!link.on) continue;
      // the oldest expired connection makes room
      const grants = link.grants.filter(g => g.kind !== 'oauth' || g.exp > Date.now() || g.refresh);
      this.access.get(id).buddy = { ...link, grants: [...grants, { id: rnd(), made: Date.now(), used: 0, ...grant }].slice(-MAX_GRANTS) };
      this.save(id);
      this.tell(id, { t: 'buddy', link: true });
    }
  }
  // the boards a secret opens right now: [{ id, grant, mode }]
  grantsOf(secret, field = 'hash') {
    if (!/^tw[br]_[A-Za-z0-9_-]{43}$/.test(secret || '')) return [];
    const hash = sha(secret), out = [];
    for (const [id, a] of this.access) {
      if (!a.buddy?.on) continue;
      for (const g of a.buddy.grants)
        if (g[field] === hash && (field !== 'hash' || !g.exp || g.exp > Date.now())) out.push({ id, grant: g, mode: g.write ? a.buddy.mode : 'read' });
    }
    return out;
  }
  // the console on this machine, see local-buddy.js
  openBoards() {
    return [...this.live].filter(([id, s]) => s.hub.clients.size && this.access.has(id)).map(([id]) => ({ id, title: this.titleOf(id) }));
  }
  // `ttl`: for a chat, which ends. Without it the access is for the tunnel: it stays until it is given back, and only
  // one per name, so that a tunnel that was killed leaves nothing behind once the next one starts. `token`: one that
  // opens other boards already
  openLocal(id, { ttl = 0, name = 'Konsole', token = '' } = {}) {
    if (!this.access.has(id)) return [404, { error: 'not_found' }];
    const old = this.grantsOf(token), link = this.linkOf(id), kind = ttl ? 'local' : 'tunnel';
    if (token && !old.some(f => f.grant.kind === kind)) return [404, { error: 'not_found' }];
    const over = g => (g.kind === 'local' && g.exp <= Date.now()) || (kind === 'tunnel' && g.kind === kind && g.name === name);
    const grants = link.grants.filter(g => !over(g));
    if (grants.length >= MAX_GRANTS) return [409, { error: 'too_many' }];
    // older accesses must not come back to life because the console needs the connection
    if (!link.on && grants.length) return [409, { error: 'link_off' }];
    const secret = token || 'twb_' + crypto.randomBytes(32).toString('base64url');
    const wasOff = !link.on || link.grants.some(g => over(g) && g.wasOff);
    this.access.get(id).buddy = { ...link, on: true, grants: [...grants, { id: rnd(), name, kind, hash: sha(secret), write: true, made: Date.now(), used: 0, ...(ttl ? { exp: Date.now() + ttl } : {}), ...(wasOff ? { wasOff } : {}) }] };
    this.save(id);
    this.tell(id, { t: 'buddy', link: true });
    return [200, { id, title: this.titleOf(id), mode: link.mode, token: secret }];
  }
  // what an access of the console opens, for its status
  localBoards(token) {
    return this.grantsOf(token).filter(f => ['local', 'tunnel'].includes(f.grant.kind)).map(({ id, mode, grant }) => ({ id, title: this.titleOf(id), mode, used: grant.used }));
  }
  closeLocal(token) {
    const found = this.grantsOf(token).filter(f => ['local', 'tunnel'].includes(f.grant.kind));
    for (const { id, grant } of found) {
      const link = this.linkOf(id), grants = link.grants.filter(g => g.id !== grant.id);
      this.access.get(id).buddy = { ...link, on: link.on && !(grant.wasOff && !grants.length), grants };
      this.save(id);
      this.tell(id, { t: 'buddy', link: true });
    }
    return found.length;
  }
  changeGrants(found, change) {
    for (const { id, grant } of found) {
      const grants = this.linkOf(id).grants.map(g => (g.id === grant.id ? change && { ...g, ...change } : g)).filter(Boolean);
      this.access.get(id).buddy = { ...this.linkOf(id), grants };
      this.save(id);
    }
  }
  touchGrant({ id, grant }) {
    if (Date.now() - (grant.used || 0) < MIN) return;
    grant.used = Date.now();
    this.save(id);
  }
  titleOf(id) {
    const { store } = this.open(id);
    try { return store.get('boards/' + id)?.title || 'Board'; } finally { this.release(id); }
  }
  // the board for a connection that has been checked already
  buddyFor(id, run) {
    const { store } = this.open(id);
    try { return run(this.file(this.access.get(id).kind, id, '.buddy.json'), store, buddy, answers); } finally { this.release(id); }
  }
  // a message to every open browser of the board; returns the clients
  tell(id, message) {
    const s = this.live.get(id);
    if (!s) return [];
    for (const c of s.hub.clients) s.hub.send(c, message);
    return [...s.hub.clients];
  }

  // the same for something to look at: resolves to what became of it in each browser
  async show(id, what, client = '') {
    const s = this.live.get(id);
    return s ? s.hub.ask({ t: 'buddy', ...what }, 1500, c => !client || c.id === client) : [];
  }

  // an exported board becomes a new board of whoever imports it
  import(token, ip, data) {
    const types = new Set(['card', 'ref', 'hl', 'cmt', 'meta', 'group', 'topic', 'post', 'q', 'agr', 'mark', 'sec']);
    if (!Array.isArray(data.items) || data.items.length > 5000) return fail(400, 'bad_file');
    const items = data.items.filter(x => x && typeof x.id === 'string' && types.has(x.type)),
      map = new Map(items.map(x => [x.id, rnd()])),
      remap = v => map.get(v) || v;
    const out = this.create(token, ip);
    if (out.error) return out;
    const { kind } = this.access.get(out.id),
      store = new Store(this.file(kind, out.id), { maxBytes: this.maxBytes[kind] }),
      from = data.board || {};
    store.persistSoon = () => {};
    store.bytes = 0;
    store.docs.clear();
    try {
      store.write('set', 'boards/' + out.id, {
        title: (typeof from.title === 'string' && from.title.slice(0, 190)) || 'Board',
        date: /^\d{4}-\d{2}-\d{2}$/.test(from.date || '') ? from.date : '',
        ts: Date.now()
      });
      for (const { id, ...raw } of items) {
        const o = { ...upgradeItem(raw), bid: out.id };
        // A board export does not include the recording sidecar.
        delete o.transcription;
        if (o.on) o.on = remap(o.on);
        if (o.type === 'meta') {
          o.refs = o.refs.filter(id => map.has(id)).map(remap);
          if (map.has(o.group)) o.group = remap(o.group);
          else delete o.group;
        }
        if (o.type === 'topic') o.refs = (Array.isArray(o.refs) ? o.refs : []).filter(id => map.has(id)).map(remap);
        if (Array.isArray(o.merged)) o.merged = o.merged.filter(m => m && typeof m.id === 'string').map(m => ({ ...m, id: rnd() }));
        for (const k of ['src', 'dst']) if (o[k] && typeof o[k] === 'object') o[k] = { id: remap(o[k].id) };
        store.write('set', 'items/' + map.get(id), o);
      }
    } catch (e) {
      this.drop(out.id);
      return fail(413, e.code === 'quota' || e.code === 'too_large' ? 'too_large' : 'bad_file');
    }
    store.persist();
    return out;
  }

  adminOf(id, token) {
    const a = this.access.get(id);
    return !!a && a.kind === 'keep' && this.isAdmin(token);
  }

  // owner or admin: the board is deleted (permanent ones are moved to <data>/trash). Second person: leaves it.
  recordingBusy(id) {
    const a = this.access.get(id);
    return require('./live-recording').sessions.has(id) || !!(a &&
      require('./transcription-api').active.has(this.file(a.kind, id, '.transcription.json')));
  }

  remove(id, token) {
    const a = this.access.get(id),
      seat = this.seat(id, token);
    if (!a || (!seat && !this.adminOf(id, token))) return fail(404, 'not_found');
    const s = this.live.get(id);
    if (seat === 'b' && !this.adminOf(id, token)) {
      delete a.members[sha(token)];
      this.save(id);
      if (s) for (const c of s.hub.clients) if (c.token === token) c.ws.close(4001);
      this.notify(id);
      return { status: 200 };
    }
    if (this.recordingBusy(id)) return fail(409, 'recording_active');
    if (s) {
      clearTimeout(s.store.timer);
      s.store.persist();
      s.store.persistSoon = () => {};
      this.live.delete(id);
      for (const c of s.hub.clients) c.ws.close(4001);
    }
    this.drop(id);
    return { status: 200 };
  }
  drop(id) {
    const { kind } = this.access.get(id);
    // Voice profiles never outlive their board, not even in the trash.
    for (const ext of ['.voices.json', '.voices.json.tmp']) fs.rmSync(this.file(kind, id, ext), { force: true });
    for (const ext of ['.json', '.access.json', '.buddy.json', '.transcription.json', '.transcription.pcm', '.transcription.json.tmp']) {
      const f = this.file(kind, id, ext);
      if (!fs.existsSync(f)) continue;
      if (kind === 'keep') {
        fs.mkdirSync(path.join(this.data, 'trash'), { recursive: true });
        fs.renameSync(f, path.join(this.data, 'trash', id + ext));
      } else fs.rmSync(f);
    }
    // the copy from before the conversion shares the fate of its board
    const old = path.resolve(path.dirname(this.file(kind, id)), '../../pre-meta', id + '.json.v2');
    if (kind === 'temp') fs.rmSync(old, { force: true });
    else if (fs.existsSync(old)) fs.renameSync(old, path.join(this.data, 'trash', id + '.json.v2'));
    this.access.delete(id);
  }

  invites(id) {
    const a = this.access.get(id),
      now = Date.now(),
      n = a.invites.length;
    a.invites = a.invites.filter(i => i.exp > now && !i.open && i.icons.length === INVITE.columns);
    if (a.invites.length !== n) this.save(id);
    return a.invites;
  }

  invite(id, token) {
    if (!this.canAccess(id, token)) return fail(404, 'not_found');
    const a = this.access.get(id), inviter = sha(token);
    const taken = new Set();
    for (const other of this.access.keys()) for (const i of this.invites(other)) taken.add(i.icons.join());
    let icons;
    do icons = Array.from({ length: INVITE.columns }, (_, col) => crypto.randomInt(INVITE.rows) * INVITE.columns + col);
    while (taken.has(icons.join()));
    a.invites = a.invites.filter(i => !this.ownsInvite(i, token, id));
    a.invites.push({ id: rnd(), inviter, icons, exp: Date.now() + INVITE.ttl });
    this.save(id);
    this.notify(id);
    return { status: 201 };
  }

  ownsInvite(invite, token, id) {
    return invite.inviter ? invite.inviter === sha(token) : invite.by === this.seat(id, token);
  }

  // revoke (accept = null), confirm (true) or decline (false) an invite
  answer(id, token, iid, accept) {
    const a = this.access.get(id),
      inv = this.canAccess(id, token) && this.invites(id).find(i => i.id === iid && this.ownsInvite(i, token, id));
    if (!inv) return fail(404, 'not_found');
    if (accept === true) {
      if (!inv.guest) return fail(409, 'nobody_waiting');
      a.members[inv.guest.hash] = inv.inviter ? 'b' : inv.seat;
    }
    a.invites = a.invites.filter(i => i !== inv);
    this.save(id);
    this.notify(id);
    return { status: 200 };
  }

  // whoever is waiting to be let in changes their mind: the invite is free again
  cancelJoin(id, token) {
    const inv = this.access.has(id) && this.invites(id).find(i => i.guest && i.guest.hash === sha(token));
    if (inv) {
      delete inv.guest;
      this.save(id);
      this.notify(id);
    }
    return { status: 200 };
  }
  join(token, ip, icons, name, color) {
    const c = /^#[0-9a-f]{6}$/i.test(color) ? color : '';
    if (this.fails.full(ip) || this.allFails.full('all')) return fail(429, 'rate_limited');
    const code = Array.isArray(icons) ? icons.join() : '';
    for (const [id, a] of this.access) {
      // an invite somebody is already waiting on is used up
      const inv = this.invites(id).find(i => !i.guest && i.icons.join() === code);
      if (!inv) continue;
      if (this.canAccess(id, token)) return fail(409, 'already_in');
      name = String(name || '').slice(0, 40);
      inv.guest = { hash: sha(token), name, c };
      this.save(id);
      this.notify(id);
      return { status: 200, id, pending: true };
    }
    this.fails.hit(ip);
    this.allFails.hit('all');
    return fail(404, 'no_invite');
  }

  joinState(id, token) {
    if (this.seat(id, token)) return { status: 200, state: 'in' };
    const waiting = this.access.has(id) && this.invites(id).some(i => i.guest && i.guest.hash === sha(token));
    return { status: 200, state: waiting ? 'pending' : 'none' };
  }

  seen(id, token) {
    const own = this.seat(id, token);
    if (!own) return fail(404, 'not_found');
    const a = this.access.get(id);
    a.joined = a.joined.filter(j => j.to !== own);
    this.save(id);
    this.notify(id);
    return { status: 200 };
  }

  // tell every connected browser of a board what its seat currently looks like
  notify(id, only) {
    const s = this.live.get(id);
    if (!s) return;
    const a = this.access.get(id),
      taken = Object.values(a.members);
    for (const c of only ? [only] : s.hub.clients) {
      const seat = this.seat(id, c.token) || 'admin';
      s.hub.send(c, {
        t: 'seat',
        seat,
        kind: a.kind,
        seats: { a: taken.includes('a'), b: taken.includes('b') },
        invites: this.invites(id)
          .filter(i => this.ownsInvite(i, c.token, id))
          .map(({ id, icons, exp, guest }) => ({ id, icons, exp, guest: guest ? { name: guest.name, c: guest.c } : null })),
        joined: a.joined.filter(j => j.to === seat).map(j => j.name)
      });
    }
  }

  open(id) {
    let s = this.live.get(id);
    if (!s) {
      const { kind } = this.access.get(id),
        store = new Store(this.file(kind, id), { maxBytes: this.maxBytes[kind] });
      this.live.set(id, (s = { id, store, hub: new Hub(store, writable(id)) }));
    }
    return s;
  }
  release(id) {
    const s = this.live.get(id);
    if (!s || s.hub.clients.size) return;
    s.store.persist();
    this.live.delete(id);
  }

  attach(id, token, ws) {
    const a = this.access.get(id);
    if (!a) return ws.close(4001, 'no access');
    if (!this.canAccess(id, token)) return ws.close(4001, 'no access');
    const s = this.open(id);
    if (s.hub.clients.size >= 20) return ws.close(4002, 'board full');
    const now = new Date();
    fs.utimesSync(this.file(a.kind, id), now, now);
    this.notify(id, s.hub.attach(ws, token));
    ws.on('close', () => {
      if (this.live.get(id) === s) this.release(id);
    });
  }

  sweep() {
    for (const [id, a] of this.access)
      if (a.kind === 'temp' && !this.live.has(id) && !this.recordingBusy(id) && Date.now() - fs.statSync(this.file('temp', id)).mtimeMs > this.ttl)
        this.drop(id);
  }

  persistAll() {
    for (const s of this.live.values()) s.store.persist();
  }
}

module.exports = { Boards, Limiter };

