'use strict';
/* `make start` with MCP=1 and WEB=1. Stand-ins replace cloudflared, tunnel-client and the public address: nothing
   leaves this machine. All data is made up. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');

const ROOT = path.join(__dirname, '..');
const URL_ = 'https://made-up-name.trycloudflare.com';
const CLOUDFLARED = `#!${process.execPath}
require('fs').writeFileSync(__dirname + '/web.json', JSON.stringify({ pid: process.pid, args: process.argv.slice(2), admin: process.env.TWINE_ADMIN }));
if (!require('fs').existsSync(__dirname + '/no-address')) console.error('INF |  ${URL_}  |');
setInterval(() => {}, 1000);`;
const CLIENT = `#!${process.execPath}
const fs = require('fs'), a = process.argv.slice(2), v = n => a[a.indexOf(n) + 1];
if (a[0] === 'health') { console.log('{}'); process.exit(fs.existsSync(v('--url-file')) ? 0 : 2); }
fs.writeFileSync(__dirname + '/mcp.json', JSON.stringify({ pid: process.pid }));
fs.writeFileSync(v('--health.url-file'), 'ready');
setInterval(() => {}, 1000);`;
// the public address would be looked up for real otherwise
const STUB = `const real = globalThis.fetch; globalThis.fetch = (u, o) => String(u).includes('trycloudflare') ? Promise.resolve(new Response('ok')) : real(u, o);`;

const until = async (what, probe) => { for (let i = 0; i < 150; i++) { if (await probe()) return; await new Promise(r => setTimeout(r, 100)); } assert.fail('timeout: ' + what); };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return false; } };

async function setup(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-start-test-')), file = n => path.join(tmp, n);
  fs.writeFileSync(file('cloudflared'), CLOUDFLARED, { mode: 0o755 });
  fs.writeFileSync(file('tunnel-client'), CLIENT, { mode: 0o755 });
  fs.writeFileSync(file('stub.js'), STUB);
  fs.writeFileSync(file('.env'), 'CONTROL_PLANE_API_KEY=made-up\nCONTROL_PLANE_TUNNEL_ID=made-up\n');
  const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const url = `http://127.0.0.1:${port}`, all = [];
  const start = env => {
    const p = spawn(process.execPath, ['scripts/start.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PATH: tmp + path.delimiter + process.env.PATH, PORT: String(port), HOST: '127.0.0.1',
      TWINE_DATA: file('data'), TWINE_ADMIN: 'made-up-secret', TWINE_BOUNDARY_MODEL: '', TWINE_TITLE_MODEL: '', TUNNEL_DIR: tmp, TUNNEL: '', BOARD: '', XDG_RUNTIME_DIR: tmp, XDG_STATE_HOME: tmp, NODE_OPTIONS: '--require ' + file('stub.js'), MCP: '', WEB: '', ...env } });
    const out = { text: '', pid: p.pid, exit: new Promise(r => p.once('close', r)), stop() { p.kill('SIGINT'); return this.exit; } };
    for (const s of [p.stdout, p.stderr]) s.on('data', d => (out.text += d));
    all.push(p);
    return out;
  };
  const pid = n => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch (e) { return null; } };
  t.after(async () => {
    for (const p of all) if (p.exitCode === null) { p.kill('SIGINT'); await new Promise(r => p.once('close', r)); }
    for (const n of ['web.json', 'mcp.json']) if (pid(n) && alive(pid(n).pid)) process.kill(pid(n).pid);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  return { tmp, file, url, start, pid, up: () => fetch(url + '/health').then(r => r.ok, () => false) };
}
async function openBoard(t, url) {
  const r = await fetch(url + '/api/boards', { method: 'POST' }), cookie = r.headers.get('set-cookie').split(';')[0], { id } = await r.json();
  const ws = new WebSocket(url.replace('http', 'ws') + '/ws?b=' + id, { headers: { cookie } });
  await new Promise(res => ws.once('open', res));
  ws.on('error', () => {});
  t.after(() => ws.close());
  return id;
}

test('Twine alone opens no way to the outside, and is not started twice', async t => {
  const c = await setup(t), run = c.start({});
  await until('ready', () => /Strg\+C/.test(run.text));
  assert.match(run.text, new RegExp('Daten: +' + c.file('data')));
  const second = c.start({});
  assert.equal(await second.exit, 1);
  assert.match(second.text, /läuft schon ein Twine/);
  assert.equal(await c.up(), true, 'the first one is not touched');
  assert.equal(await run.stop(), 0);
  assert.deepEqual([c.pid('web.json'), c.pid('mcp.json'), await c.up()], [null, null, false]);
});

test('both tunnels together, one can fall over, and Ctrl+C leaves nothing behind', async t => {
  const c = await setup(t), run = c.start({ MCP: '1', WEB: '1' });
  await until('waiting for a board', () => /Öffne das Board/.test(run.text));
  assert.match(run.text, new RegExp('Öffentlich: +' + URL_));
  const id = await openBoard(t, c.url);
  await until('ready', () => /Strg\+C beendet|Beenden mit Strg\+C/.test(run.text) && /Tunnel  verbunden/.test(run.text));
  const web = c.pid('web.json'), mcp = c.pid('mcp.json');
  assert.deepEqual([web.args.slice(-2), web.admin], [['--url', c.url], undefined], 'cloudflared learns no password');
  const access = () => JSON.parse(fs.readFileSync(c.file(`data/boards/temp/${id}.access.json`), 'utf8')).buddy;
  assert.equal(access().grants.length, 1);
  // what comes through Cloudflare looks local, but must not get the rights of this console
  const { key } = JSON.parse(fs.readFileSync(c.file('data/local.json'), 'utf8'));
  const ask = headers => fetch(c.url + '/local/boards', { method: 'POST', headers: { 'x-twine-local': key, ...headers }, body: '{}' }).then(r => r.status);
  assert.deepEqual([await ask({}), await ask({ 'cf-ray': 'x' }), await ask({ 'x-forwarded-for': '203.0.113.9' })], [200, 404, 404]);

  process.kill(web.pid, 'SIGKILL');
  await until('the notice', () => /Cloudflare-Tunnel ist unerwartet beendet/.test(run.text));
  assert.deepEqual([await c.up(), alive(mcp.pid)], [true, true]);

  assert.equal(await run.stop(), 0);
  assert.match(run.text, /widerrufen[^]*Alles gestoppt/);
  assert.deepEqual([alive(mcp.pid), await c.up(), access().grants], [false, false, []]);
});

test('stops cleanly while it waits for a board or an address', async t => {
  const c = await setup(t), run = c.start({ MCP: '1' });
  await until('waiting for a board', () => /Öffne das Board/.test(run.text));
  assert.equal(await run.stop(), 0);
  assert.deepEqual([c.pid('mcp.json'), await c.up()], [null, false]);
  fs.writeFileSync(c.file('no-address'), '');
  const other = c.start({ WEB: '1' });
  await until('cloudflared', () => c.pid('web.json'));
  assert.equal(await other.stop(), 0);
  assert.deepEqual([alive(c.pid('web.json').pid), await c.up()], [false, false]);
});
