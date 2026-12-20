'use strict';
/* Test helper: runs a real Twine server on a free port with a throwaway data directory. */
const { spawn } = require('child_process');
const net = require('net');
const fs = require('fs'),
  os = require('os'),
  path = require('path');

const ROOT = path.join(__dirname, '..');

const freePort = () =>
  new Promise((res, rej) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
    s.on('error', rej);
  });

async function startServer(env = {}) {
  const port = await freePort();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-test-'));
  const proc = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      TWINE_DATA: data,
      TWINE_ADMIN: 'secret',
      TWINE_JOIN_DELAY: '30',
      TWINE_TITLE_MODEL: '',
      TWINE_BOUNDARY_MODEL: '', // a local .env must not switch on model calls
      ...env
    }
  });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(url + '/health')).ok) break;
    } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  return {
    url,
    data,
    async stop() {
      if (proc.exitCode === null) {
        proc.kill('SIGTERM');
        await new Promise(r => proc.once('exit', r));
      }
      fs.rmSync(data, { recursive: true, force: true });
    }
  };
}

module.exports = { startServer, ROOT };
