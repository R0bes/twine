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
const { Hub } = require('./hub');
const buddy = require('./buddy');

const MB = 1024 * 1024;
const MIN = 60e3;
const HOUR = 3600e3;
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
      return run(this.file(this.access.get(id).kind, id, '.buddy.json'), store, buddy);
    } finally {
      this.release(id);
    }
  }

  // an exported board becomes a new board of whoever imports it
  import(token, ip, data) {
    const types = new Set(['card', 'ref', 'hl', 'cmt', 'post', 'q', 'agr', 'mark', 'sec']);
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
      for (const { id, ...o } of items) {
        o.bid = out.id;
        // A board export does not include the recording sidecar.
        delete o.transcription;
        if (o.on) o.on = remap(o.on);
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
      // whoever takes the seat next has to allow the shared mode again
      if (!Object.values(a.members).includes('b')) delete a.shared;
      else if (a.shared) a.shared.on = a.shared.on.filter(d => d !== sha(token));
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
    this.access.delete(id);
  }

  // the names found on a permanent board, so an admin can tell the seats apart
  names(id, token) {
    if (!this.adminOf(id, token)) return fail(404, 'not_found');
    const people = this.open(id).store.get('meta/people') || {};
    this.release(id);
    const name = (x, placeholder) => {
      const n = (people[x] && people[x].n) || '';
      return n === placeholder ? '' : n;
    };
    return { status: 200, names: { a: name('a', 'Person A'), b: name('b', 'Person B') } };
  }

  // an unlocked admin takes a seat on a permanent board (e.g. one migrated from before seats existed)
  claim(id, token, seat) {
    if (!this.adminOf(id, token) || !['a', 'b'].includes(seat)) return fail(404, 'not_found');
    this.access.get(id).members[sha(token)] = seat;
    this.save(id);
    this.notify(id);
    return { status: 200 };
  }

  invites(id) {
    const a = this.access.get(id),
      now = Date.now(),
      n = a.invites.length;
    a.invites = a.invites.filter(i => i.exp > now && !i.open && i.icons.length === INVITE.columns);
    if (a.invites.length !== n) this.save(id);
    return a.invites;
  }

  invite(id, token, seat) {
    const own = this.seat(id, token);
    if (!own) return fail(404, 'not_found');
    const a = this.access.get(id);
    // everyone may add a device of their own. The other seat is filled by the owner,
    // or by whoever is there first if it is still empty (migrated boards).
    const empty = !Object.values(a.members).includes(seat);
    if (!['a', 'b'].includes(seat) || (seat !== own && own !== 'a' && !empty)) return fail(403, 'forbidden');
    const taken = new Set();
    for (const other of this.access.keys()) for (const i of this.invites(other)) taken.add(i.icons.join());
    let icons;
    do icons = Array.from({ length: INVITE.columns }, (_, col) => crypto.randomInt(INVITE.rows) * INVITE.columns + col);
    while (taken.has(icons.join()));
    a.invites = a.invites.filter(i => i.seat !== seat); // one invite per seat: a new one revokes the old
    a.invites.push({ id: rnd(), seat, by: own, icons, exp: Date.now() + INVITE.ttl });
    this.save(id);
    this.notify(id);
    return { status: 201 };
  }

  // revoke (accept = null), confirm (true) or decline (false) an invite
  answer(id, token, iid, accept) {
    const own = this.seat(id, token),
      a = this.access.get(id),
      inv = own && this.invites(id).find(i => i.id === iid);
    if (!inv || inv.by !== own) return fail(404, 'not_found');
    if (accept === true) {
      if (!inv.guest) return fail(409, 'nobody_waiting');
      a.members[inv.guest.hash] = inv.seat;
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
      if (this.seat(id, token)) return fail(409, 'already_in');
      name = String(name || '').slice(0, 40);
      const device = Object.values(a.members).includes(inv.seat);
      inv.guest = { hash: sha(token), name, c };
      this.save(id);
      this.notify(id);
      return { status: 200, id, device, pending: true };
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

  /* Shared mode: both people allow it once per board, then each device can be switched to it and back.
     A device in shared mode stands for neither person. Both may sit at the same device, so either name can be
     confirmed there; that gives nobody a right they did not have, because agreeing stays impossible in this mode. */
  shared(id, token, { allow, revoke, on } = {}) {
    if (!this.seat(id, token)) return fail(404, 'not_found');
    const a = this.access.get(id),
      s = a.shared || { ok: {}, on: [] },
      device = sha(token);
    if (revoke === true) delete a.shared;
    else if (allow === 'a' || allow === 'b') a.shared = { ...s, ok: { ...s.ok, [allow]: true } };
    else if (typeof on === 'boolean') {
      if (on && !(s.ok.a && s.ok.b)) return fail(409, 'not_allowed_by_both');
      a.shared = { ...s, on: [...s.on.filter(d => d !== device), ...(on ? [device] : [])] };
    } else return fail(400, 'bad_request');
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
      const seat = this.seat(id, c.token);
      s.hub.send(c, {
        t: 'seat',
        seat,
        kind: a.kind,
        seats: { a: taken.includes('a'), b: taken.includes('b') },
        shared: {
          ok: { a: !!a.shared?.ok.a, b: !!a.shared?.ok.b },
          on: !!a.shared?.on.includes(sha(c.token))
        },
        invites: this.invites(id)
          .filter(i => i.by === seat)
          .map(({ guest, ...i }) => ({ ...i, guest: guest ? { name: guest.name, c: guest.c } : null })),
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
    if (!this.seat(id, token))
      return ws.close(...(this.adminOf(id, token) ? [4003, 'choose a seat'] : [4001, 'no access']));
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

module.exports = { Boards };
