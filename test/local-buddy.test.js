'use strict';
/* `make buddy`: the console gets its own access to one open board and gives it back. All data is made up. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');
const { startServer } = require('./server');

const ROOT = path.join(__dirname, '..');
const until = async f => { for (let i = 0; i < 100; i++) { const v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 50)); } throw new Error('timeout'); };
async function setup(t) {
  const srv = await startServer();
  t.after(() => srv.stop());
  let cookie = '';
  const api = async (method, p, body) => {
    const r = await fetch(srv.url + '/api/' + p, { method, headers: { cookie }, body: body && JSON.stringify(body) });
    cookie = r.headers.get('set-cookie')?.split(';')[0] || cookie;
    return r.json();
  };
  const open = async () => {
    const { id } = await api('POST', 'boards');
    const ws = new WebSocket(srv.url.replace('http', 'ws') + '/ws?b=' + id, { headers: { cookie } });
    await new Promise(r => ws.once('open', r));
    t.after(() => ws.close());
    return id;
  };
  const file = path.join(srv.data, 'local.json'), { key } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const local = async (what, body = {}, headers = {}) => {
    const r = await fetch(srv.url + '/local/' + what, { method: 'POST', headers: { 'x-twine-local': key, ...headers }, body: JSON.stringify(body) });
    return { http: r.status, ...(await r.json()) };
  };
  const mcp = token => fetch(srv.url + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' }).then(r => r.status);
  return { srv, api, open, local, mcp, file, key };
}

test('only this machine with the key of this run, never through a proxy or a page', async t => {
  const { srv, open, local, mcp, file } = await setup(t);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual((await local('boards')).boards, [], 'closed boards are not listed');
  const id = await open();
  await until(async () => (await local('boards')).boards[0]?.id === id);
  for (const headers of [{ 'x-twine-local': 'x' }, { 'x-twine-local': '' }, { 'x-forwarded-for': '127.0.0.1' }, { 'cf-connecting-ip': '1.2.3.4' }, { origin: srv.url }])
    assert.equal((await local('open', { board: id }, headers)).http, 404);
  assert.equal((await fetch(srv.url + '/local/boards')).status, 404);
  assert.equal((await fetch(srv.url + '/local.json')).status, 404);
  assert.equal((await local('open', { board: 'abc' })).http, 404);
  assert.equal(await mcp('x'), 404, 'nothing was switched on');
});

test('the access is there for one board and ends with the chat', async t => {
  const { api, open, local, mcp } = await setup(t);
  const id = await open(), other = await open();
  const link = b => api('GET', `boards/${b}/buddy/link`);
  const { token, mode } = await local('open', { board: id });
  assert.equal(mode, 'propose');
  assert.equal(await mcp(token), 200);
  assert.deepEqual([(await link(id)).on, (await link(id)).grants.map(g => g.name), (await link(other)).on], [true, ['Konsole'], false]);
  assert.equal((await local('close', { token })).closed, 1);
  assert.deepEqual([(await link(id)).on, (await link(id)).grants.length], [false, 0], 'as it was before');

  // a connection somebody has set up stays, with its mode
  await api('POST', `boards/${id}/buddy/link`, { action: 'set', on: true, mode: 'read' });
  const mine = await api('POST', `boards/${id}/buddy/link`, { action: 'token', name: 'Mein Client', write: false });
  const second = await local('open', { board: id });
  assert.equal(second.mode, 'read');
  assert.equal((await local('close', { token: mine.token })).closed, 0, 'only its own');
  await local('close', { token: second.token });
  assert.deepEqual([(await link(id)).on, (await link(id)).grants.map(g => g.name), await mcp(mine.token)], [true, ['Mein Client'], 200]);
  // what was switched off does not come back through the console
  await api('POST', `boards/${id}/buddy/link`, { action: 'set', on: false });
  assert.equal((await local('open', { board: id })).error, 'link_off');
  assert.equal(await mcp(mine.token), 404);
});

// a stand-in for the client: writes down how it was started and calls the board with what it got
function fakeClient(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-client-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'out.json');
  fs.writeFileSync(path.join(dir, name), `#!${process.execPath}
const args = process.argv.slice(2), i = args.indexOf('--mcp-config'), config = i < 0 ? '' : require('fs').readFileSync(args[i + 1], 'utf8');
const url = i < 0 ? JSON.parse(args.find(a => a.includes('.url=')).split('=').slice(1).join('=')) : JSON.parse(config).mcpServers.twine.url;
fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + process.env.TWINE_BUDDY_TOKEN }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' })
  .then(r => require('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify({ status: r.status, url, leaked: (args.join(' ') + config).includes(process.env.TWINE_BUDDY_TOKEN), nested: Object.keys(process.env).filter(k => /^CLAUDE/.test(k)) })));
`, { mode: 0o755 });
  return { dir, result: () => JSON.parse(fs.readFileSync(out, 'utf8')) };
}
const run = (dir, env) => new Promise(resolve => {
  const p = spawn(process.execPath, ['scripts/buddy.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH, BOARD: '', CLAUDECODE: '1', ...env } });
  let text = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', d => (text += d));
  p.on('exit', code => resolve({ code, text }));
});

test('make buddy joins the running Twine, starts the client with the board and cleans up', async t => {
  const { srv, api, open, file } = await setup(t), id = await open();
  for (const name of ['claude', 'codex']) {
    const fake = fakeClient(t, name), r = await run(fake.dir, { TWINE_DATA: srv.data, AGENT: name });
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /verbunden: schlägt vor/);
    assert.doesNotMatch(r.text, /twb_/);
    assert.deepEqual(fake.result(), { status: 200, url: srv.url + '/mcp', leaked: false, nested: [] });
    assert.equal((await api('GET', `boards/${id}/buddy/link`)).on, false);
  }
  assert.ok(fs.existsSync(file), 'the server that was there goes on');
  assert.equal((await run(fakeClient(t, 'claude').dir, { TWINE_DATA: srv.data, AGENT: 'claude', BOARD: 'ffff' })).code, 1);
});

test('make buddy starts Twine if none is running and stops it afterwards', async t => {
  const { srv, open } = await setup(t), id = await open(), port = new URL(srv.url).port;
  // the same port with other data: never a second server on top
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-test-'));
  t.after(() => fs.rmSync(empty, { recursive: true, force: true }));
  const fake = fakeClient(t, 'claude');
  assert.match((await run(fake.dir, { TWINE_DATA: empty, PORT: port, AGENT: 'claude' })).text, /läuft schon ein Twine/);
  fs.cpSync(path.join(srv.data, 'boards'), path.join(empty, 'boards'), { recursive: true });
  const free = await new Promise(r => { const s = require('node:net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const r = await run(fake.dir, { TWINE_DATA: empty, PORT: String(free), AGENT: 'claude', BOARD: `http://127.0.0.1:${free}/?b=${id}` });
  assert.equal(r.code, 0, r.text);
  assert.equal(fake.result().status, 200);
  await assert.rejects(fetch(`http://127.0.0.1:${free}/health`));
  assert.equal(fs.existsSync(path.join(empty, 'local.json')), false);
});
