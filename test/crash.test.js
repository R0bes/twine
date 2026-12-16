'use strict';
/* Requests from strangers that must not take the server down. */
const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const WebSocket = require('ws');
const { startServer } = require('./server');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const raw = (url, text) =>
  new Promise(done => {
    const s = net.connect(new URL(url).port, '127.0.0.1', () => s.write(text));
    s.on('error', () => {});
    setTimeout(() => (s.destroy(), done()), 400);
  });
const alive = async url => {
  await sleep(300);
  return fetch(url + '/health').then(
    r => r.ok,
    () => false
  );
};

const attacks = {
  'a body that cannot be turned into a string': url =>
    fetch(url + '/api/admin', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: { toString: 1, valueOf: 1 } }),
      signal: AbortSignal.timeout(1500)
    }).catch(() => {}),
  'an unparsable url': url => raw(url, 'GET //[ HTTP/1.1\r\nHost: x\r\n\r\n'),
  'an unparsable websocket url': url =>
    raw(url, 'GET //[ HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'),
  'an oversized websocket message': async url => {
    const res = await fetch(url + '/api/boards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    });
    const { id } = await res.json();
    const cookie = res.headers.get('set-cookie').split(';')[0];
    const ws = new WebSocket(url.replace('http', 'ws') + '/ws?b=' + id, { headers: { cookie } });
    ws.on('error', () => {});
    await new Promise(r => ws.once('message', r));
    ws.send('x'.repeat(600 * 1024));
    await sleep(500);
    ws.terminate();
  }
};

for (const [name, attack] of Object.entries(attacks))
  test('the server survives ' + name, async t => {
    const srv = await startServer();
    t.after(() => srv.stop());
    await attack(srv.url);
    assert.ok(await alive(srv.url));
  });
