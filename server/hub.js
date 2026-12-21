'use strict';
/* WebSocket protocol between browser and store.

   client -> server
     { t:'sub',   id, kind:'doc',   path }
     { t:'sub',   id, kind:'query', col, where:[[field,value],…], order:[field,'asc'|'desc']|null }
     { t:'unsub', id }
     { t:'write', id, op:'set'|'update'|'delete', path, data }
     { t:'presence', data:{…} }
     { t:'shown', act, state }                 what became of something Buddy wanted to show
   server -> client
     { t:'hello', id }                         connection accepted
     { t:'snap',  id, path, data }             current state of a subscribed document (data null = missing)
     { t:'snap',  id, docs:[{id,data}] }       current result of a subscribed query
     { t:'snap',  id, changed:[{id,data}], removed:[id] }   what changed in it since
     { t:'ack',   id, ok, error? }             result of a write
     { t:'seat',  seat, kind, seats, invites, joined }   own seat and invites (sent by boards.js)
     { t:'peers', peers:[{id,presence}] }      everyone connected, sent on every presence change */
const crypto = require('crypto');

const STATES = ['shown', 'background', 'partial', 'offered', 'blocked', 'failed'];

class Hub {
  constructor(store, writable = () => true) {
    this.writable = writable;
    this.store = store;
    this.clients = new Set();
    this.waiting = new Map(); // act -> (client, state)
    store.on('change', p => this.changed(p));
  }

  attach(ws, token) {
    const c = { ws, token, id: crypto.randomBytes(6).toString('hex'), subs: new Map(), presence: {} };
    this.clients.add(c);
    this.send(c, { t: 'hello', id: c.id });
    this.broadcastPeers();
    ws.on('message', raw => {
      let m;
      try {
        m = JSON.parse(raw);
      } catch (e) {
        return;
      }
      try {
        this.handle(c, m);
      } catch (e) {
        if (m && m.t === 'write') this.send(c, { t: 'ack', id: m.id, ok: false, error: e.code || 'failed' });
      }
    });
    ws.on('close', () => {
      this.clients.delete(c);
      this.broadcastPeers();
    });
    return c;
  }

  handle(c, m) {
    switch (m.t) {
      case 'sub': {
        const spec =
          m.kind === 'doc'
            ? { kind: 'doc', path: String(m.path) }
            : {
                kind: 'query',
                col: String(m.col),
                where: Array.isArray(m.where) ? m.where.filter(w => Array.isArray(w) && w.length === 2) : [],
                order: Array.isArray(m.order) ? m.order : null
              };
        c.subs.set(m.id, spec);
        this.push(c, m.id, spec);
        break;
      }
      case 'unsub':
        c.subs.delete(m.id);
        break;
      case 'write':
        if (!this.writable(m.op, m.path)) throw Object.assign(new Error('forbidden'), { code: 'forbidden' });
        this.store.write(m.op, m.path, m.data);
        this.send(c, { t: 'ack', id: m.id, ok: true });
        break;
      case 'shown':
        this.waiting.get(m.act)?.(c, m.state);
        break;
      case 'presence':
        c.presence = m.data && typeof m.data === 'object' ? m.data : {};
        this.broadcastPeers();
        break;
    }
  }

  /* Sends `message` to every browser and waits a moment for each to say what it did with it: 'shown', 'partial' (some
     targets are not there), 'offered' (it does not follow, so there is only a hint), 'background' (done, but
     the page is not in view), 'blocked' (sound needs a press there first) or 'failed'. No answer: 'unknown'. */
  ask(message, ms, wanted = () => true) {
    const act = crypto.randomBytes(6).toString('hex'), clients = [...this.clients].filter(wanted), said = new Map();
    return new Promise(resolve => {
      const done = () => { clearTimeout(timer); this.waiting.delete(act); resolve(clients.map(c => ({ id: c.id, follows: c.presence?.followBuddy === true, state: said.get(c) || 'unknown' }))); };
      const timer = setTimeout(done, ms);
      this.waiting.set(act, (c, state) => {
        if (!clients.includes(c) || said.has(c) || !STATES.includes(state)) return;
        said.set(c, state);
        if (said.size === clients.length) done();
      });
      for (const c of clients) this.send(c, { ...message, act });
      if (!clients.length) done();
    });
  }

  // send the current state of one subscription
  push(c, id, spec) {
    if (spec.kind === 'doc') this.send(c, { t: 'snap', id, path: spec.path, data: this.store.get(spec.path) });
    else this.send(c, { t: 'snap', id, docs: this.store.query(spec.col, spec.where, spec.order) });
  }

  // documents of one collection changed (a path, or several from a batch). A query without an order only gets
  // what changed; the browser already holds the rest. One failing subscription must not stop the others.
  changed(change) {
    const paths = [].concat(change),
      col = paths[0].slice(0, paths[0].lastIndexOf('/'));
    for (const c of this.clients)
      for (const [id, spec] of c.subs)
        try {
          if (spec.kind === 'doc') {
            if (paths.includes(spec.path)) this.push(c, id, spec);
          } else if (spec.col === col) {
            if (spec.order) this.push(c, id, spec);
            else this.send(c, { t: 'snap', id, ...this.delta(spec, paths) });
          }
        } catch (e) {
          console.error('push failed', id, e.message);
        }
  }

  delta(spec, paths) {
    const changed = [],
      removed = [];
    for (const p of paths) {
      const data = this.store.get(p),
        key = p.slice(p.lastIndexOf('/') + 1);
      if (data && spec.where.every(([k, v]) => data[k] === v)) changed.push({ id: key, data });
      else removed.push(key);
    }
    return { changed, removed };
  }

  broadcastPeers() {
    const peers = [...this.clients].map(c => ({ id: c.id, presence: c.presence }));
    for (const c of this.clients) this.send(c, { t: 'peers', peers });
  }

  send(c, m) {
    if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m));
  }
}

module.exports = { Hub };
