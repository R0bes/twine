'use strict';
/* What the console commands share (buddy.js, tunnel.js): find the Twine of this data directory or start one, and pick
   a board in the console. */
const fs = require('fs'), path = require('path');
const readline = require('readline/promises');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });
const { FILE } = require('../server/local-buddy');
const DATA = path.resolve(process.env.TWINE_DATA || path.join(ROOT, 'data'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stop = text => { throw Object.assign(new Error(text), { plain: true }); };
const healthy = url => fetch(url + '/health', { signal: AbortSignal.timeout(2000) }).then(async r => (await r.text()) === 'ok', () => false);

const twine = {
  url: '', key: '',
  async ask(what, body = {}) {
    const r = await fetch(`${this.url}/local/${what}`, { method: 'POST', headers: { 'x-twine-local': this.key }, body: JSON.stringify(body), signal: AbortSignal.timeout(10e3) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  },
  async find() {
    try { Object.assign(this, JSON.parse(fs.readFileSync(path.join(DATA, FILE), 'utf8'))); } catch (e) { return false; }
    return (await healthy(this.url)) && (await this.ask('boards').catch(() => ({}))).status === 200;
  }
};

// the running Twine, or a new one: then its process is returned, and whoever asked has to stop it
async function connect(logFile) {
  if (await twine.find()) return null;
  const url = `http://127.0.0.1:${Number(process.env.PORT) || 8787}`;
  if (await healthy(url)) stop(`Auf ${url} läuft schon ein Twine, das diesen Weg nicht kennt oder andere Daten benutzt. Starte es neu und versuche es noch einmal.`);
  const log = fs.openSync(logFile, 'w', 0o600);
  // a session of its own: Ctrl+C in this console is not meant for it
  const server = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], { cwd: process.cwd(), detached: true, stdio: ['ignore', log, log] });
  fs.closeSync(log);
  for (let i = 0; i < 100 && server.exitCode === null; i++) {
    if (await twine.find()) return server;
    await sleep(100);
  }
  server.kill('SIGTERM');
  stop('Twine ist nicht gestartet:\n' + fs.readFileSync(logFile, 'utf8').slice(-2000));
}

// BOARD, else the board that is open in the browser; `leaveOut`: ids that need no choice any more
async function chooseBoard({ onAbort, leaveOut = [] }) {
  const wanted = process.env.BOARD?.trim();
  if (wanted) return (/[?&]b=([a-f0-9]+)/.exec(wanted) || [])[1] || wanted;
  const open = async () => (await twine.ask('boards')).boards.filter(b => !leaveOut.includes(b.id));
  let boards = await open();
  if (!boards.length) {
    if (leaveOut.length) return null;
    console.log(`Öffne das Board im Browser: ${twine.url}\nIch warte darauf ... (Strg+C bricht ab)`);
    while (!boards.length) { await sleep(700); boards = await open(); }
  }
  if (boards.length === 1) return boards[0].id;
  console.log('Mehrere Boards sind offen:\n' + boards.map((b, i) => `  ${i + 1}  ${b.title}`).join('\n'));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const closed = new Promise((_, no) => rl.once('close', () => no(Object.assign(new Error('Kein Board gewählt. Nenne eines mit BOARD=<Adresse>.'), { plain: true }))));
  rl.on('SIGINT', onAbort);
  try {
    for (;;) {
      const pick = boards[Number(await Promise.race([rl.question('Mit welchem verbinden? '), closed])) - 1];
      if (pick) return pick.id;
    }
  } finally { closed.catch(() => {}); rl.close(); }
}

const MODES = { read: 'nur lesen', propose: 'schlägt vor, ihr entscheidet auf dem Board', direct: 'darf direkt eintragen' };
const REFUSED = {
  link_off: 'Die direkte Verbindung dieses Boards ist ausgeschaltet, hat aber noch alte Zugänge. Schalte sie im Buddy-Bereich ein oder widerrufe die Zugänge.',
  too_many: 'Dieses Board hat schon zu viele Zugänge. Widerrufe einen im Buddy-Bereich.',
  not_found: 'Dieses Board gibt es hier nicht.'
};

module.exports = { ROOT, DATA, twine, connect, chooseBoard, sleep, stop, MODES, REFUSED };
