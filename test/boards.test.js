'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const WebSocket = require('ws');
const { startServer } = require('./server');
const { Store } = require('../server/store');
const { Boards } = require('../server/boards');
const { migrate } = require('../server/migrate');

test('boards, seats and invites over http and websocket', async t => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const browser = () => {
    let cookie = '';
    const api = async (method, p, body) => {
      const r = await fetch(srv.url + '/api/' + p, {
        method,
        headers: { cookie },
        body: body && JSON.stringify(body)
      });
      cookie = r.headers.get('set-cookie').split(';')[0];
      return { http: r.status, ...(await r.json()) };
    };
    // resolves with the seat message and the ack of one write, or with the close code
    const socket = (id, path = 'items/x') =>
      new Promise(res => {
        const ws = new WebSocket(srv.url.replace('http', 'ws') + '/ws?b=' + id, { headers: { cookie } });
        const out = {};
        ws.on('close', code => res({ code }));
        ws.on('message', raw => {
          const m = JSON.parse(raw);
          if (m.t === 'seat' && !out.seat) {
            Object.assign(out, m);
            ws.send(JSON.stringify({ t: 'write', id: 1, op: 'set', path, data: { n: 1 } }));
          }
          if (m.t === 'ack') {
            ws.removeAllListeners('close');
            ws.on('close', () => res({ ...out, ok: m.ok, error: m.error }));
            ws.close();
          }
        });
      });
    return { api, socket };
  };
  const owner = browser(),
    guest = browser(),
    admin = browser();
  await owner.api('GET', 'me');
  await guest.api('GET', 'me');
  const { id } = await owner.api('POST', 'boards', {});
  assert.equal((await owner.socket(id)).ok, true);
  assert.equal((await owner.socket(id, 'other/x')).error, 'forbidden');
  assert.equal((await guest.socket(id)).code, 4001);
  assert.equal((await guest.api('POST', `boards/${id}/invites`, { seat: 'b' })).http, 404);

  // the guest waits until the owner confirms; the invite works once
  await owner.api('POST', `boards/${id}/invites`, { seat: 'b' });
  let inv = (await owner.socket(id)).invites[0];
  assert.deepEqual(
    inv.icons.map(i => i % 5),
    [0, 1, 2, 3, 4],
    'one icon from each column'
  );
  assert.ok(inv.icons.every(i => i >= 0 && i < 25) && inv.exp > Date.now());
  assert.equal((await guest.api('POST', 'join', { icons: inv.icons, name: 'Kai' })).pending, true);
  assert.equal((await browser_()).http, 404);
  async function browser_() {
    const b = browser();
    await b.api('GET', 'me');
    return b.api('POST', 'join', { icons: inv.icons });
  }
  assert.equal((await guest.socket(id)).code, 4001);
  assert.equal((await owner.api('POST', `boards/${id}/invites/${inv.id}`, { accept: true })).http, 200);
  assert.equal((await guest.api('GET', 'join?b=' + id)).state, 'in');
  assert.equal((await guest.socket(id)).seat, 'b');
  assert.equal((await guest.api('POST', `boards/${id}/invites`, { seat: 'a' })).http, 403);

  // shared mode: both allow it once, then every device is switched on its own
  const shared = (who, body) => who.api('POST', `boards/${id}/shared`, body);
  assert.deepEqual((await owner.socket(id)).shared, { ok: { a: false, b: false }, on: false });
  assert.equal((await shared(browser(), { allow: 'a' })).http, 404);
  assert.equal((await shared(owner, { allow: 'c' })).http, 400);
  assert.equal((await shared(owner, { allow: 'a' })).http, 200);
  assert.equal((await shared(owner, { on: true })).http, 409);
  assert.equal((await shared(guest, { allow: 'b' })).http, 200);
  assert.equal((await shared(owner, { on: true })).http, 200);
  assert.deepEqual((await owner.socket(id)).shared, { ok: { a: true, b: true }, on: true });
  assert.equal((await guest.socket(id)).shared.on, false);
  await shared(owner, { on: false });
  assert.deepEqual((await owner.socket(id)).shared, { ok: { a: true, b: true }, on: false });
  await shared(owner, { on: true });
  assert.equal((await shared(guest, { revoke: true })).http, 200);
  assert.deepEqual((await owner.socket(id)).shared, { ok: { a: false, b: false }, on: false });
  await shared(owner, { allow: 'a' });
  await shared(guest, { allow: 'b' });

  // the second person leaving does not delete the board
  assert.equal((await guest.api('DELETE', 'boards/' + id)).http, 200);
  assert.equal((await guest.socket(id)).code, 4001);
  assert.equal((await owner.socket(id)).seat, 'a');
  assert.equal((await owner.socket(id)).shared.ok.a, false, 'a new second person has to allow the shared mode again');

  // admin: unlocking creates nothing, then lists and creates permanent boards
  await admin.api('GET', 'me');
  assert.equal((await admin.api('POST', 'admin', { password: 'nope' })).http, 403);
  assert.equal((await admin.api('POST', 'admin', { password: 'secret' })).http, 200);
  assert.deepEqual((await admin.api('GET', 'me')).boards, []);
  const keep = (await admin.api('POST', 'boards', {})).id;
  // permanent boards are no exception: there is only one kind of invite, and it needs a confirmation
  await admin.api('POST', `boards/${keep}/invites`, { seat: 'b', open: true });
  inv = (await admin.socket(keep)).invites[0];
  assert.equal(inv.icons.length, 5);
  assert.equal((await guest.api('POST', 'join', { icons: inv.icons, name: 'Kai' })).pending, true);
  assert.equal((await guest.socket(keep)).code, 4001);
  assert.equal((await admin.api('POST', `boards/${keep}/invites/${inv.id}`, { accept: true })).http, 200);
  assert.equal((await guest.socket(keep)).seat, 'b');

  // on a board without members (migrated), whoever takes a seat first can invite into the empty one
  const orphan = (await admin.api('POST', 'boards', {})).id;
  const other = browser();
  await other.api('GET', 'me');
  await other.api('POST', 'admin', { password: 'secret' });
  assert.equal((await other.socket(orphan)).code, 4003);
  assert.equal((await other.api('POST', `boards/${orphan}/seat`, { seat: 'b' })).http, 200);
  assert.equal((await other.api('POST', `boards/${orphan}/invites`, { seat: 'a' })).http, 403);

  // failed attempts are rate limited
  let last;
  for (let i = 0; i < 10; i++) last = await guest.api('POST', 'join', { icons: [99] });
  assert.equal(last.http, 429);
});

const tmp = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  return dir;
};

test('only idle small boards expire', t => {
  const b = new Boards(tmp(t), { TWINE_ADMIN: 'x' });
  const small = b.create('t', '1').id;
  b.setAdmin('t', '1', 'x');
  const keep = b.create('t', '1').id;
  const old = new Date(Date.now() - 8 * 864e5);
  fs.utimesSync(b.file('temp', small), old, old);
  fs.utimesSync(b.file('keep', keep), old, old);
  b.sweep();
  assert.ok(!b.access.has(small));
  assert.ok(b.access.has(keep));
});

test('migration keeps the old files and turns boards with content into permanent boards', t => {
  const dir = tmp(t);
  const s = new Store(path.join(dir, 'twine.json'));
  s.docs.set('boards/one', { title: 'One' });
  s.docs.set('boards/empty', { title: '' });
  s.docs.set('items/i1', { bid: 'one' });
  s.docs.set('meta/people', { a: { n: 'Mira', c: '#d6336c' } });
  s.persist();
  const before = fs.readFileSync(s.file, 'utf8');
  assert.equal(migrate(dir), 1);
  assert.equal(fs.readFileSync(path.join(dir, 'pre-rework', 'twine.json'), 'utf8'), before);
  const b = new Boards(dir, { TWINE_ADMIN: 'x' });
  b.setAdmin('t', '1', 'x');
  const [board] = b.list('t');
  assert.deepEqual([board.title, board.kind], ['One', 'keep']);
  const out = new Store(b.file('keep', board.id));
  assert.equal(out.get('items/i1').bid, board.id);
  assert.equal(out.get('meta/people').a.c, '#a7207b');
  assert.equal(migrate(dir), 0);
});

test('store quota blocks growth but not deletion', () => {
  const s = new Store(path.join(os.tmpdir(), 'twine-unused.json'), { maxBytes: 100 });
  s.persistSoon = () => {};
  s.write('set', 'a/1', { t: 'x'.repeat(50) });
  assert.throws(() => s.write('set', 'a/2', { t: 'x'.repeat(50) }), { code: 'quota' });
  s.write('delete', 'a/1');
  s.write('set', 'a/2', { t: 'x'.repeat(50) });
});

test('trying a code takes its time on the server', async t => {
  const srv = await startServer({ TWINE_JOIN_DELAY: '400' });
  t.after(() => srv.stop());
  const t0 = Date.now();
  const res = await fetch(srv.url + '/api/join', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ icons: [0, 1, 2, 3, 4] })
  });
  assert.equal(res.status, 404);
  assert.ok(Date.now() - t0 >= 400);
});
