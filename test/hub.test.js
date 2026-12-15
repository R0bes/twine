'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os'),
  fs = require('fs'),
  path = require('path');
const { EventEmitter } = require('events');
const { Store } = require('../server/store');
const { Hub } = require('../server/hub');

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'twine-')), 'db.json');

// minimal stand-in for a ws socket: records what the hub sends
function fakeSocket() {
  const ws = new EventEmitter();
  ws.readyState = 1;
  ws.sent = [];
  ws.send = s => ws.sent.push(JSON.parse(s));
  ws.recv = m => ws.emit('message', JSON.stringify(m));
  return ws;
}

test('a malformed query subscription does not break other clients', () => {
  const hub = new Hub(new Store(tmp()));
  const bad = fakeSocket(),
    good = fakeSocket();
  hub.attach(bad);
  hub.attach(good);
  bad.recv({ t: 'sub', id: 'b', kind: 'query', col: 'items', where: [1, null, ['bid']] });
  good.recv({ t: 'sub', id: 'g', kind: 'query', col: 'items' });
  good.recv({ t: 'write', id: 'w1', op: 'set', path: 'items/x', data: { a: 1 } });

  assert.deepStrictEqual(
    good.sent.find(m => m.t === 'ack'),
    { t: 'ack', id: 'w1', ok: true }
  );
  const snaps = good.sent.filter(m => m.t === 'snap' && m.id === 'g');
  assert.deepStrictEqual(snaps.at(-1).docs, [{ id: 'x', data: { a: 1 } }]);
});
