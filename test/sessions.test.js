'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const WebSocket = require('ws');
const { startServer } = require('./server');
const { Store } = require('../server/store');
const { Sessions } = require('../server/sessions');

test('sessions over http and websocket', async t => {
  const srv = await startServer({ TWINE_SESSIONS: '1', TWINE_ADMIN: 'secret', TWINE_CREATE_PER_HOUR: '4' });
  t.after(() => srv.stop());
  const create = async body => {
    const r = await fetch(srv.url + '/api/sessions', { method: 'POST', body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  // send messages on a fresh connection, resolve with the first reply that matches
  const ask = (key, msg, match) =>
    new Promise((res, rej) => {
      const ws = new WebSocket(srv.url.replace('http', 'ws') + '/ws?k=' + key);
      ws.on('close', code => rej(new Error('closed ' + code)));
      ws.on('message', raw => {
        const m = JSON.parse(raw);
        if (m.t === 'hello') ws.send(JSON.stringify(msg));
        if (match(m)) {
          ws.once('close', () => res(m));
          ws.removeAllListeners('close').once('close', () => res(m));
          ws.close();
        }
      });
    });
  const write = key => ask(key, { t: 'write', id: 1, op: 'set', path: 'boards/x', data: { n: 1 } }, m => m.t === 'ack');
  const read = key => ask(key, { t: 'sub', id: 2, kind: 'doc', path: 'boards/x' }, m => m.t === 'snap');

  assert.match(await (await fetch(srv.url)).text(), /Neue Session/);
  const a = await create({}),
    b = await create({});
  assert.equal(a.kind, 'temp');
  assert.equal((await write(a.key)).ok, true);
  assert.deepEqual((await read(a.key)).data, { n: 1 });
  assert.equal((await read(b.key)).data, null, 'sessions are isolated');
  assert.equal((await read(srv.key)).data, null, 'main board is isolated');
  await assert.rejects(read('unknown'), /4001/);
  assert.equal((await create({ password: 'nope' })).status, 403);
  assert.equal((await create({ password: 'secret' })).kind, 'keep');
  assert.equal((await create({})).status, 429);
});

test('only idle temporary sessions expire', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-sess-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const s = new Sessions(dir, { TWINE_ADMIN: 'x' });
  const temp = s.create('1', ''),
    keep = s.create('1', 'x');
  const old = new Date(Date.now() - 8 * 864e5);
  for (const r of [temp, keep]) fs.utimesSync(s.file(r.kind, r.key), old, old);
  s.sweep();
  assert.ok(!fs.existsSync(s.file('temp', temp.key)));
  assert.ok(fs.existsSync(s.file('keep', keep.key)));
});

test('store quota blocks growth but not deletion', () => {
  const s = new Store(path.join(os.tmpdir(), 'twine-unused.json'), { maxBytes: 100 });
  s.persistSoon = () => {};
  s.write('set', 'a/1', { t: 'x'.repeat(50) });
  assert.throws(() => s.write('set', 'a/2', { t: 'x'.repeat(50) }), { code: 'quota' });
  s.write('delete', 'a/1');
  s.write('set', 'a/2', { t: 'x'.repeat(50) });
});
