'use strict';
const fs = require('node:fs/promises');
const { replayTranscript } = require('../server/replay');

async function main() {
  const [file, speed = '10', interval = '1', startWord = '0', count = 'Infinity'] = process.argv.slice(2);
  if (!file) throw new Error('Usage: node scripts/replay.js <transcript.json> [speed=10] [intervalSeconds=1] [startWord=0] [count]');
  const data = JSON.parse(await fs.readFile(file, 'utf8'));
  for await (const event of replayTranscript(data, {
    speed: Number(speed), interval: Number(interval), startWord: Number(startWord), count: Number(count)
  })) {
    if (!process.stdout.write(JSON.stringify(event) + '\n'))
      await new Promise(resolve => process.stdout.once('drain', resolve));
  }
}
main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
