'use strict';
/* `make start`: Twine, and on request its two ways to the outside, in one console. Ctrl+C ends all of it.

     MCP=1   the OpenAI tunnel, so that ChatGPT reaches the open board (scripts/tunnel.js)
     WEB=1   a Cloudflare quick tunnel, so that browsers elsewhere reach Twine (needs cloudflared)

   Both also work as settings in .env. A tunnel that fails or ends does not take Twine with it: a recording may be running. */
const { spawn } = require('child_process');
const path = require('path');
const { ROOT, DATA, twine, sleep, stop } = require('./local-twine');

const on = name => /^(1|true|yes|on)$/i.test((process.env[name] || '').trim());
const MCP = on('MCP'), WEB = on('WEB');
const LOCAL = `http://127.0.0.1:${Number(process.env.PORT) || 8787}`;
const PUBLIC = /https:\/\/[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com/;

const healthy = (url, ms = 2000) => fetch(url + '/health', { signal: AbortSignal.timeout(ms) }).then(async r => (await r.text()) === 'ok', () => false);
const gone = child => !child || child.exitCode !== null || child.signalCode !== null || child.failed;
const ended = child => new Promise(r => (gone(child) ? r() : child.once('close', r)));
// `apart`: a session of its own, so that Ctrl+C reaches only this script, which then stops everything in order
function run(command, args, { apart = true, ...options } = {}) {
  const child = spawn(command, args, { cwd: ROOT, detached: apart, ...options });
  child.on('error', () => { child.failed = true; });
  return child;
}
const tunnel = what => run(process.execPath, [path.join(__dirname, 'tunnel.js'), what], { apart: what === 'stop', stdio: 'inherit' });

let server, web, mcp, shared = false, stopping = null;
function finish(code) {
  return (stopping ||= (async () => {
    if (!gone(mcp)) { mcp.kill('SIGTERM'); await ended(mcp); }
    if (shared) await ended(tunnel('stop')); // before Twine: only a running Twine can take the access back
    if (!gone(web)) { web.kill('SIGTERM'); await ended(web); }
    if (!gone(server)) { server.kill('SIGTERM'); await ended(server); } // Twine saves before it exits
    console.log('Alles gestoppt.');
    process.exit(code);
  })());
}

async function startServer() {
  if (await healthy(LOCAL)) stop(`Auf ${LOCAL} läuft schon ein Twine. Beende es zuerst${MCP && !WEB ? ', oder verbinde es mit: make tunnel-start' : ''}.`);
  // behind Cloudflare every visitor would otherwise share one address, and with it the limits against guessing
  server = run(process.execPath, ['server/index.js'], { stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, ...(WEB ? { HOST: '127.0.0.1', TWINE_TRUST_PROXY: '1' } : {}) } });
  server.once('close', () => { if (!stopping) { console.error('Twine ist unerwartet beendet.'); finish(1); } });
  for (let i = 0; i < 100 && !gone(server) && !stopping; i++) {
    if (await twine.find()) { console.log(`Twine:       ${twine.url}\nDaten:       ${DATA}`); return; }
    await sleep(100);
  }
  if (!stopping) stop('Twine ist nicht gestartet.');
}

async function startWeb() {
  let log = '', url = '';
  // it gets nothing of Twine's settings, there are passwords among them
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|HOME|LANG|TZ|SSL_CERT_\w+|(https?|no|all)_proxy)$/i.test(k)));
  web = run('cloudflared', ['tunnel', '--grace-period', '1s', '--url', LOCAL], { stdio: ['ignore', 'ignore', 'pipe'], env });
  web.stderr.on('data', d => { if (!url) { log = (log + d).slice(-20000); url = (PUBLIC.exec(log) || [''])[0]; } });
  for (let i = 0; i < 300 && !url && !gone(web) && !stopping; i++) await sleep(100);
  if (stopping) return;
  if (!url) {
    console.error(`Cloudflare: ${web.failed ? 'cloudflared ist nicht installiert.' : 'keine Adresse bekommen.\n' + log.slice(-1500)}\nTwine läuft ohne öffentliche Adresse weiter.`);
    if (!gone(web)) web.kill('SIGTERM');
    return;
  }
  web.once('close', () => { if (!stopping) console.error('Der Cloudflare-Tunnel ist unerwartet beendet. Twine läuft weiter, aber nur auf diesem Rechner.'); });
  console.log(`Öffentlich:  ${url}`);
  if (process.env.TWINE_ADMIN && process.env.TWINE_ADMIN.length < 8) console.log('ACHTUNG: TWINE_ADMIN ist kurz, und die Seite ist jetzt öffentlich.');
  // a new address can take a while until it resolves; nobody has to wait for that
  (async () => {
    for (const end = Date.now() + 60e3; Date.now() < end && !gone(web) && !stopping; await sleep(2000))
      if (await healthy(url, 5000)) return console.log('Die öffentliche Adresse antwortet.');
    if (!gone(web) && !stopping) console.log('ACHTUNG: Die öffentliche Adresse antwortet von hier aus nicht. Erst testen, bevor du sie verschickst, oder neu starten.');
  })();
}

async function startMcp() {
  mcp = tunnel('start');
  await ended(mcp);
  if (stopping) return;
  shared = mcp.exitCode === 0;
  if (mcp.exitCode === 130) return finish(0); // Ctrl+C while it was asking for a board
  if (!shared) console.error('Der OpenAI-Tunnel läuft nicht. Twine läuft weiter; noch einmal versuchen: make tunnel-start');
}

for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => finish(0));
process.stdout.on('error', () => {}); // the console may be closed already
process.stderr.on('error', () => {});
(async () => {
  await startServer();
  if (WEB && !stopping) await startWeb();
  if (MCP && !stopping) await startMcp();
  if (!stopping) console.log('Beenden mit Strg+C.');
})().catch(e => { console.error(e.plain ? e.message : e); finish(1); });
