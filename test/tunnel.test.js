'use strict';
/* `make tunnel-*` with a stand-in for OpenAI's tunnel-client: nothing leaves this machine. All data is made up. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const WebSocket = require('ws');
const { startServer } = require('./server');

const ROOT = path.join(__dirname, '..');
const KEY = 'sk-made-up-key-0123456789', ID = 'tunnel_0123456789abcdef0123456789abcdef';
// writes down how it was started, asks the MCP server like the real one, and says ready if that worked
const CLIENT = `#!${process.execPath}
const fs = require('fs'), a = process.argv.slice(2), v = n => a[a.indexOf(n) + 1];
if (a[0] === '--version') console.log('0.0.1+abc');
else if (a[0] === 'health') { const ok = fs.existsSync(v('--url-file')) && fs.readFileSync(v('--url-file'), 'utf8') === 'ready'; console.log(JSON.stringify({ result: ok ? 'pass' : 'fail', readyz: ok ? {} : { error: 'mcp probe failed' } })); process.exit(ok ? 0 : 2); }
else {
  const [k, ref] = process.env.MCP_EXTRA_HEADERS.split(': '), auth = process.env[ref.slice(4)];
  fetch(v('--mcp.server-url'), { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', [k]: auth }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' }).then(async r => {
    fs.appendFileSync(__dirname + '/runs', JSON.stringify({ pid: process.pid, status: r.status, args: a, auth, id: process.env.CONTROL_PLANE_TUNNEL_ID, other: process.env.TWINE_ADMIN }) + '\\n');
    fs.writeFileSync(v('--log.file'), 'key ' + process.env.CONTROL_PLANE_API_KEY + ' id ' + process.env.CONTROL_PLANE_TUNNEL_ID + ' auth ' + auth + '\\n');
    if (process.env.BROKEN) return process.exit(1);
    fs.writeFileSync(v('--health.url-file'), 'ready');
  });
  setInterval(() => {}, 1000);
}`;

async function setup(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-tunnel-test-')), dir = path.join(tmp, 'client');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'tunnel-client'), CLIENT, { mode: 0o755 });
  const credentials = (text = `CONTROL_PLANE_API_KEY=${KEY}\nCONTROL_PLANE_TUNNEL_ID=${ID}\n`, name = '.env') => fs.writeFileSync(path.join(dir, name), text);
  credentials();
  const run = (what, env = {}) => new Promise(resolve => {
    const p = spawn(process.execPath, ['scripts/tunnel.js', what], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, TWINE_ADMIN: 'secret', TUNNEL: '', BOARD: '', TUNNEL_DIR: dir, XDG_RUNTIME_DIR: tmp, XDG_STATE_HOME: tmp, ...env } });
    let text = '';
    for (const s of [p.stdout, p.stderr]) s.on('data', d => (text += d));
    p.on('exit', code => { assert.doesNotMatch(text, /sk-made|twb_[A-Za-z0-9]|tunnel_0123/, 'no secrets in the output'); resolve({ code, text }); });
  });
  const runs = () => { try { return fs.readFileSync(path.join(dir, 'runs'), 'utf8').trim().split('\n').map(l => JSON.parse(l)); } catch (e) { return []; } };
  const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return false; } };
  t.after(() => { for (const r of runs()) if (alive(r.pid)) process.kill(r.pid); fs.rmSync(tmp, { recursive: true, force: true }); });
  return { tmp, dir, credentials, run, runs, alive };
}
async function withBoards(t) {
  const srv = await startServer();
  t.after(() => srv.stop());
  let cookie = '';
  const api = async (method, p, body) => {
    const r = await fetch(srv.url + '/api/' + p, { method, headers: { cookie }, body: body && JSON.stringify(body) });
    cookie = r.headers.get('set-cookie')?.split(';')[0] || cookie;
    return r.json();
  };
  const open = async () => {
    const { id } = await api('POST', 'boards'), ws = new WebSocket(srv.url.replace('http', 'ws') + '/ws?b=' + id, { headers: { cookie } });
    await new Promise(r => ws.once('open', r));
    t.after(() => ws.close());
    return id;
  };
  return { srv, open, link: id => api('GET', `boards/${id}/buddy/link`) };
}

test('one tunnel for the running Twine, more boards on request, and nothing is left after stopping', async t => {
  const c = await setup(t), { srv, open, link } = await withBoards(t), id = await open(), env = { TWINE_DATA: srv.data };
  assert.equal((await c.run('status', env)).code, 1);
  const first = await c.run('start', env);
  assert.equal(first.code, 0, first.text);
  assert.match(first.text, /antwortet mit 12 Werkzeugen[^]*verbunden/);
  const [r] = c.runs();
  assert.deepEqual([r.status, r.id, r.other], [200, ID, undefined], 'its own credentials and nothing of the server');
  assert.ok(!r.args.join(' ').includes(KEY) && !r.args.join(' ').includes('twb_'), 'no secrets in the command line');
  assert.match(r.args.join(' '), /--mcp\.oauth-discovery disabled .*--health\.listen-addr 127\.0\.0\.1:0/);
  assert.deepEqual((await link(id)).grants.map(g => [g.name, g.kind]), [['ChatGPT', 'tunnel']]);

  assert.match((await c.run('start', env)).text, /läuft schon/);
  const other = await open();
  assert.equal((await link(other)).on, false, 'opening a board gives nothing away');
  assert.equal((await c.run('start', env)).code, 0);
  assert.equal((await link(other)).on, true);
  assert.equal(c.runs().length, 1, 'still the same process');
  assert.match((await c.run('logs', env)).text, /key … id … auth/);

  // killed: the next start replaces it and leaves no old access behind
  process.kill(r.pid, 'SIGKILL');
  assert.match((await c.run('status', env)).text, /Tunnel  läuft nicht/);
  assert.equal((await c.run('start', env)).code, 0);
  assert.equal(c.runs().length, 2);
  assert.equal((await link(id)).grants.length, 1);
  // other credentials: the client is started again with them
  c.credentials(`CONTROL_PLANE_API_KEY=${KEY}x\nCONTROL_PLANE_TUNNEL_ID=${ID}\n`);
  assert.match((await c.run('start', env)).text, /startet neu/);
  assert.equal(c.alive(c.runs()[1].pid), false);

  const stopped = await c.run('stop', env);
  assert.match(stopped.text, /gestoppt[^]*widerrufen[^]*Twine läuft weiter/);
  assert.equal(c.runs().some(x => c.alive(x.pid)), false);
  for (const b of [id, other]) assert.deepEqual([(await link(b)).on, (await link(b)).grants.length], [false, 0]);
  assert.match((await c.run('stop', env)).text, /läuft nicht/);
});

test('starts Twine as well if needed, and stops only what it has started', async t => {
  const c = await setup(t), { srv, open } = await withBoards(t), id = await open();
  const data = path.join(c.tmp, 'data');
  fs.cpSync(path.join(srv.data, 'boards'), path.join(data, 'boards'), { recursive: true });
  const port = await new Promise(r => { const s = require('node:net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(String(p))); }); });
  const env = { TWINE_DATA: data, PORT: port, BOARD: `http://127.0.0.1:${port}/?b=${id}` }, health = () => fetch(`http://127.0.0.1:${port}/health`).then(r => r.ok, () => false);
  const started = await c.run('start', env);
  assert.equal(started.code, 0, started.text);
  assert.match(started.text, /Twine gestartet[^]*mit dem Tunnel gestartet/);
  assert.equal(await health(), true);
  assert.equal((await c.run('stop', env)).code, 0);
  assert.equal(await health(), false);
  // a start that fails takes everything back
  c.credentials(`CONTROL_PLANE_API_KEY=${KEY}\nCONTROL_PLANE_TUNNEL_ID=${ID}\nBROKEN=1\n`);
  const failed = await c.run('start', env);
  assert.equal(failed.code, 1);
  assert.match(failed.text, /nicht bereit/);
  assert.equal(await health(), false);
  const [file] = fs.readdirSync(path.join(data, 'boards/temp')).filter(f => f.endsWith('.access.json'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data, 'boards/temp', file), 'utf8')).buddy.grants, []);
});

test('says what is missing, and a second tunnel has credentials of its own', async t => {
  const c = await setup(t);
  assert.match((await c.run('start', { TUNNEL: 'zwei' })).text, /\.env\.zwei fehlt/);
  c.credentials('CONTROL_PLANE_API_KEY=\n', '.env.zwei');
  assert.match((await c.run('start', { TUNNEL: 'zwei' })).text, /CONTROL_PLANE_API_KEY fehlt/);
  assert.equal((await c.run('start', { TUNNEL: '../x' })).code, 1);
  fs.rmSync(path.join(c.dir, 'tunnel-client'));
  assert.match((await c.run('start')).text, /make tunnel-install/);
  assert.equal(c.runs().length, 0);
});

test('credentials and the program cannot be committed', { skip: !fs.existsSync(path.join(ROOT, '.git')) && 'not a checkout' }, () => {
  const ignored = f => { try { execFileSync('git', ['check-ignore', '-q', '--no-index', f], { cwd: ROOT }); return true; } catch (e) { return false; } };
  assert.deepEqual(['.env', '.env.zwei', 'tunnel-client', 'cloudflared', '.env.example'].map(f => ignored('openai_tunnel/' + f)), [true, true, true, true, false]);
  assert.match(fs.readFileSync(path.join(ROOT, '.dockerignore'), 'utf8'), /^openai_tunnel$/m);
});
