'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { startServer } = require('./server');

// fetch() normalises paths, so send the raw request line ourselves
const rawGet = (url, p) =>
  new Promise((res, rej) => {
    const u = new URL(url);
    http
      .get({ host: u.hostname, port: u.port, path: p }, r => {
        r.resume();
        res(r.statusCode);
      })
      .on('error', rej);
  });

test('server: static files, bad paths', async t => {
  const srv = await startServer();
  t.after(() => srv.stop());

  await t.test('serves the client', async () => {
    assert.strictEqual(await rawGet(srv.url, '/'), 200);
    assert.strictEqual(await rawGet(srv.url, '/js/net.js'), 200);
  });

  await t.test('malformed URL encoding is rejected without crashing', async () => {
    assert.strictEqual(await rawGet(srv.url, '/%'), 400);
    assert.strictEqual(await rawGet(srv.url, '/health'), 200);
  });

  await t.test('no files outside client/, not even from sibling dirs', async () => {
    assert.strictEqual(await rawGet(srv.url, '/..%2fclient-x/a.txt'), 403);
    assert.strictEqual(await rawGet(srv.url, '/..%2fpackage.json'), 403);
  });
});
