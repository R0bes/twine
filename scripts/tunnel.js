'use strict';
/* The OpenAI Secure MCP Tunnel: ChatGPT reaches the /mcp of this Twine, without a public address.

     node scripts/tunnel.js start|stop|status|logs|install

   tunnel-client asks OpenAI for work and passes it on to 127.0.0.1. It gets an access of its own to chosen boards, sent
   as a fixed header; the MCP server itself knows nothing about OpenAI.

   Env: TUNNEL_DIR (default openai_tunnel), TUNNEL (another set of credentials: .env.<name>), BOARD, PORT, TWINE_DATA.
   What is running is noted in the user's runtime directory: it is private even where the project's disk knows no
   permissions, and gone after a restart of the machine, like the processes. */
const fs = require('fs'), os = require('os'), path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const dotenv = require('dotenv');
const { ROOT, DATA, twine, connect, chooseBoard, sleep, stop, MODES, REFUSED } = require('./local-twine');

const NAME = (process.env.TUNNEL || '').trim();
if (NAME && !/^[A-Za-z0-9_-]{1,30}$/.test(NAME)) { console.error('TUNNEL darf nur Buchstaben, Ziffern, - und _ enthalten.'); process.exit(1); }
const DIR = path.resolve(ROOT, process.env.TUNNEL_DIR || 'openai_tunnel');
const ENV_FILE = path.join(DIR, NAME ? '.env.' + NAME : '.env');
const BIN = path.join(DIR, process.platform === 'win32' ? 'tunnel-client.exe' : 'tunnel-client');
const OWN = path.join('twine-tunnel', crypto.createHash('sha256').update(DATA).digest('hex').slice(0, 8) + (NAME ? '-' + NAME : ''));
const RUN = path.join(process.env.XDG_RUNTIME_DIR || path.join(os.homedir(), '.cache'), OWN);
// the log may grow, and the runtime directory is memory
const LOGS = path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), OWN);
const at = name => path.join(RUN, name);
const STATE = at('state.json'), LOG = path.join(LOGS, 'tunnel.log'), PID = at('tunnel.pid'), HEALTH = at('health.url');
const ACCESS = 'ChatGPT' + (NAME ? ` (${NAME})` : '');

const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) { return null; } };
const writeState = s => fs.writeFileSync(STATE, JSON.stringify(s), { mode: 0o600 });
// a number alone may belong to another program by now
const command = pid => { try { return execFileSync('ps', ['-ww', '-o', 'args=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return ''; } };
const tunnelRuns = s => !!s?.tunnel && command(s.tunnel).includes(PID);
const serverRuns = s => !!s?.server && command(s.server).includes('server/index.js');
async function kill(pid, runs, ms = 8000) {
  try { process.kill(pid, 'SIGTERM'); } catch (e) { return; }
  for (const end = Date.now() + ms; Date.now() < end && runs(); ) await sleep(100);
  if (runs()) process.kill(pid, 'SIGKILL');
}
// live: the process answers; ready: it reaches Twine and has asked OpenAI for work at least once
function health(s) {
  let out = '';
  try {
    execFileSync(BIN, ['health', '--json', '--require-control-plane-poll', '--pid', String(s.tunnel), '--url-file', HEALTH], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10e3 });
    return { ready: true };
  } catch (e) { out = e.stdout; }
  try { const h = JSON.parse(out); return { ready: false, error: h.healthz?.error || h.readyz?.error || h.readyz?.body || h.control_plane_poll?.error || '' }; } catch (e) { return { ready: false }; }
}
const secrets = () => { try { return Object.values(dotenv.parse(fs.readFileSync(ENV_FILE))).filter(v => v.length > 12); } catch (e) { return []; } };
// the client redacts its log itself; this is for whatever it might miss
const redact = text => [...secrets(), readState()?.token].filter(Boolean).reduce((t, v) => t.split(v).join('…'), text).replace(/\b(sk-|twb_|tunnel_)[A-Za-z0-9_-]{8,}/g, '$1…');
const tail = n => { try { return redact(fs.readFileSync(LOG, 'utf8').trimEnd().split('\n').filter(l => !/msg="OnSt(art|op) hook/.test(l)).slice(-n).join('\n')); } catch (e) { return ''; } };

function config() {
  if (!fs.existsSync(BIN)) stop(`Der Tunnel-Client fehlt (${BIN}). Hole ihn mit: make tunnel-install`);
  let env;
  try { env = dotenv.parse(fs.readFileSync(ENV_FILE)); } catch (e) { stop(`${ENV_FILE} fehlt. Vorlage: openai_tunnel/.env.example`); }
  for (const k of ['CONTROL_PLANE_API_KEY', 'CONTROL_PLANE_TUNNEL_ID']) if (!env[k]) stop(`${k} fehlt in ${ENV_FILE}.`);
  return env;
}

async function mcpAnswers(token) {
  const r = await fetch(twine.url + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}', signal: AbortSignal.timeout(5000) }).catch(() => null);
  return r?.status === 200 ? (await r.json()).result.tools.length : 0;
}

async function share(state) {
  const { boards = [] } = state.token ? await twine.ask('status', { token: state.token }) : {};
  if (!boards.length) state.token = '';
  const id = await chooseBoard({ onAbort: () => abort(130), leaveOut: boards.map(b => b.id) });
  if (!id || boards.some(b => b.id === id)) return;
  const got = await twine.ask('open', { board: id, tunnel: ACCESS, token: state.token });
  if (got.status !== 200) stop(REFUSED[got.error] || REFUSED.not_found);
  state.token = got.token;
  console.log(`ChatGPT bekommt Zugang zu „${got.title}“: ${MODES[got.mode]}.`);
}

let abort = code => process.exit(code);
async function start() {
  const env = config();
  for (const d of [RUN, LOGS]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  // two starts at the same time would make two tunnels
  let lock;
  try { lock = fs.openSync(at('lock'), 'wx'); } catch (e) {
    const age = Date.now() - fs.statSync(at('lock')).mtimeMs, by = Number(fs.readFileSync(at('lock'), 'utf8'));
    if ((by && command(by).includes('tunnel.js')) || age < 2000) stop('Der Tunnel wird gerade schon gestartet.');
    fs.rmSync(at('lock'), { force: true });
    lock = fs.openSync(at('lock'), 'wx');
  }
  fs.writeSync(lock, String(process.pid)); fs.closeSync(lock);
  process.on('exit', () => fs.rmSync(at('lock'), { force: true }));

  const old = readState(), state = { ...old };
  // what this start has begun goes away again if it does not work out
  let running = tunnelRuns(state), done = false;
  abort = async code => {
    if (done) return;
    done = true;
    if (!running) { writeState(state); await stopAll(true).catch(() => {}); }
    process.exit(code);
  };
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => abort(130));
  try {
    const server = await connect(path.join(LOGS, 'server.log'));
    if (server) {
      server.unref();
      state.server = server.pid;
      writeState(state);
      console.log(`Twine gestartet: ${twine.url}`);
    } else if (!serverRuns(state)) delete state.server; // somebody else's: it stays when the tunnel stops
    await share(state);
    writeState(state);
    if (!(await mcpAnswers(state.token))) stop(`Der MCP-Endpunkt ${twine.url}/mcp antwortet nicht.`);
    // the client reads the address, the access and the credentials only when it starts
    const mark = crypto.createHash('sha256').update(JSON.stringify([twine.url, state.token, env])).digest('hex');
    if (running && state.mark !== mark) {
      console.log('Adresse, Zugang oder Zugangsdaten sind neu, der Tunnel startet neu.');
      await kill(state.tunnel, () => tunnelRuns(state));
      running = false;
    }
    if (running && health(state).ready) return console.log('Der Tunnel läuft schon.\n') || status();
    if (running) { await kill(state.tunnel, () => tunnelRuns(state)); running = false; }

    for (const f of [PID, HEALTH]) fs.rmSync(f, { force: true });
    fs.writeFileSync(LOG, '', { mode: 0o600 });
    const child = spawn(BIN, ['run', '--mcp.server-url', twine.url + '/mcp', '--mcp.oauth-discovery', 'disabled', '--mcp.startup-wait-timeout', '20s', '--control-plane.initial-poll-timeout', '1s',
      '--health.listen-addr', env.HEALTH_LISTEN_ADDR || '127.0.0.1:0', '--health.url-file', HEALTH, '--pid.file', PID, '--log.file', LOG, '--log.format', 'struct-text'],
    // the secrets go through the environment, where only this user can see them, not through the command line
    { cwd: DIR, detached: true, stdio: 'ignore', env: { PATH: process.env.PATH, HOME: process.env.HOME, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(https?_proxy|no_proxy|all_proxy|SSL_CERT_\w+|XDG_\w+|LANG|TZ)$/i.test(k))), ...env,
      MCP_EXTRA_HEADERS: 'Authorization: env:TWINE_TUNNEL_AUTH', TWINE_TUNNEL_AUTH: 'Bearer ' + state.token } });
    let failed = '';
    child.on('error', e => { failed = e.message; });
    child.unref();
    Object.assign(state, { tunnel: child.pid, mark, since: Date.now() });
    writeState(state);
    process.stdout.write('Der Tunnel verbindet sich ...');
    let h = {};
    for (const end = Date.now() + 45e3; Date.now() < end && !failed && child.exitCode === null; ) {
      h = fs.existsSync(HEALTH) ? health(state) : {};
      if (h.ready) break;
      await sleep(500);
    }
    console.log();
    if (!h.ready) stop(`Der Tunnel ist nicht bereit geworden${failed ? ': ' + failed : ''}. Das Ende seines Protokolls:\n${tail(15)}`);
    await status();
  } catch (e) {
    console.error(e.plain ? e.message : e);
    await abort(1);
  }
}

async function stopAll(quiet) {
  const s = readState(), say = t => quiet || console.log(t);
  if (!s) return say('Der Tunnel läuft nicht.');
  if (tunnelRuns(s)) { await kill(s.tunnel, () => tunnelRuns(s)); say('Der Tunnel ist gestoppt.'); } else say('Der Tunnel lief nicht mehr.');
  if (s.token) {
    if (await twine.find()) { await twine.ask('close', { token: s.token }); say('Der Zugang von ChatGPT ist widerrufen.'); }
    else say('Twine läuft nicht. Der alte Zugang ist wertlos, denn sein Schlüssel wird jetzt gelöscht.');
  }
  if (serverRuns(s)) { await kill(s.server, () => serverRuns(s)); say('Twine ist gestoppt.'); }
  else if (await twine.find()) say(`Twine läuft weiter: ${twine.url}`);
  for (const f of [STATE, PID, HEALTH]) fs.rmSync(f, { force: true });
}

const version = () => { try { return (/\d+\.\d+\.\d+/.exec(execFileSync(BIN, ['--version'], { encoding: 'utf8', timeout: 10e3 })) || [''])[0]; } catch (e) { return ''; } };
async function status() {
  const s = readState(), up = await twine.find(), runs = tunnelRuns(s), h = runs ? health(s) : {};
  console.log(`Twine   ${up ? `läuft: ${twine.url}${serverRuns(s) ? ' (mit dem Tunnel gestartet)' : ''}` : 'läuft nicht'}`);
  console.log(`Daten   ${DATA}`); // a tunnel belongs to its data directory: from another checkout it is not seen
  const tools = up && s?.token ? await mcpAnswers(s.token) : 0;
  if (runs || s?.token) console.log(`MCP     ${tools ? `antwortet mit ${tools} Werkzeugen` : 'antwortet dem Tunnel nicht'}`);
  console.log(`Tunnel  ${!runs ? 'läuft nicht' : h.ready ? `verbunden seit ${new Date(s.since).toLocaleString('de')}` : `läuft, ist aber nicht bereit${h.error ? ': ' + redact(String(h.error)) : ''} (make tunnel-logs)`}`);
  const { boards = [] } = up && s?.token ? await twine.ask('status', { token: s.token }) : {};
  if (runs || s?.token) console.log(boards.length ? 'Boards  ' + boards.map(b => `${b.title}: ${MODES[b.mode]}`).join('\n        ') : 'Boards  keines. make tunnel-start gibt das offene Board frei');
  if (!(runs && h.ready && tools)) process.exitCode = 1;
}

async function logs() {
  if (!fs.existsSync(LOG)) stop('Es gibt noch kein Protokoll.');
  console.log(tail(40));
  if (!process.stdout.isTTY) return;
  let size = fs.statSync(LOG).size;
  for (;;) { // until Ctrl+C
    await sleep(500);
    const now = fs.existsSync(LOG) ? fs.statSync(LOG).size : 0;
    if (now < size) size = 0;
    if (now === size) continue;
    const buf = Buffer.alloc(now - size), fd = fs.openSync(LOG, 'r');
    fs.readSync(fd, buf, 0, buf.length, size);
    fs.closeSync(fd);
    const whole = buf.lastIndexOf(10) + 1; // a secret could be cut in two otherwise
    process.stdout.write(redact(buf.subarray(0, whole).toString()));
    size += whole;
  }
}

/* From the releases of openai/tunnel-client, checked against their list of checksums. TUNNEL_CLIENT_VERSION (e.g.
   v0.0.23) asks for a certain one, otherwise it is the latest. */
async function install() {
  const wanted = (process.env.TUNNEL_CLIENT_VERSION || '').trim(), repo = 'https://api.github.com/repos/openai/tunnel-client/releases/';
  if (wanted && !/^v\d+\.\d+\.\d+$/.test(wanted)) stop('TUNNEL_CLIENT_VERSION sieht so aus: v0.0.23');
  const get = async url => { const r = await fetch(url, { headers: { 'user-agent': 'twine' }, signal: AbortSignal.timeout(180e3) }); if (!r.ok) stop(`${url} antwortet mit ${r.status}.`); return r; };
  const release = await (await get(repo + (wanted ? 'tags/' + wanted : 'latest'))).json(), tag = release.tag_name, have = version();
  if ('v' + have === tag) return console.log(`Der Tunnel-Client ist schon da: ${tag}`);
  if (tunnelRuns(readState())) stop(`${tag} ist verfügbar, installiert ist v${have}. Stoppe zuerst den Tunnel: make tunnel-stop`);
  const system = { linux: 'linux', darwin: 'darwin', win32: 'windows' }[process.platform], cpu = { x64: 'amd64', arm64: 'arm64' }[process.arch];
  const file = `tunnel-client-${tag}-${system}-${cpu}.zip`, url = name => release.assets.find(a => a.name === name)?.browser_download_url || stop(`${tag} hat keine Datei ${name}.`);
  console.log(`Lade ${file} ...`);
  const [zip, sums] = await Promise.all([get(url(file)).then(async r => Buffer.from(await r.arrayBuffer())), get(url('SHA256SUMS.txt')).then(r => r.text())]);
  const sum = sums.split('\n').map(l => l.trim().split(/\s+\*?/)).find(([, name]) => name?.split('/').pop() === file)?.[0];
  if (!sum || sum !== crypto.createHash('sha256').update(zip).digest('hex')) stop('Die Prüfsumme stimmt nicht. Nichts wurde installiert.');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-tunnel-'));
  try {
    fs.writeFileSync(path.join(tmp, 'a.zip'), zip);
    try { execFileSync('unzip', ['-q', '-j', path.join(tmp, 'a.zip'), '-d', path.join(tmp, 'x')]); } catch (e) { stop('Zum Auspacken fehlt unzip, oder das Archiv ist beschädigt.'); }
    const name = path.basename(BIN);
    if (!fs.existsSync(path.join(tmp, 'x', name))) stop(`Im Archiv fehlt ${name}.`);
    fs.mkdirSync(DIR, { recursive: true });
    fs.copyFileSync(path.join(tmp, 'x', name), BIN + '.new');
    fs.chmodSync(BIN + '.new', 0o755);
    fs.renameSync(BIN + '.new', BIN);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log(`Installiert: ${have ? `v${have} → ` : ''}${tag} in ${DIR}`);
}

const run = { start, stop: () => stopAll(false), status, logs, install }[process.argv[2]];
if (!run) { console.error('start, stop, status, logs oder install'); process.exit(1); }
run().catch(e => { console.error(e.plain ? e.message : e); process.exitCode = 1; });
