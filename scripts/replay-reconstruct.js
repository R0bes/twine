'use strict';
const fs = require('node:fs/promises');
const { replayTranscript } = require('../server/replay');
const { createReconstructor } = require('../server/reconstruction');
const { loadExperiment } = require('../server/experiment');
const { createBuffer } = require('../server/transcription-buffer');

async function main() {
  const [file, model, speed = '10', count = '120', nameA = 'A', nameB = 'B'] = process.argv.slice(2);
  if (!file || !model) throw new Error('Usage: node scripts/replay-reconstruct.js <file> <model> [speed] [count] [nameA] [nameB]');
  const data = JSON.parse(await fs.readFile(file, 'utf8'));
  const client = createReconstructor();
  const experiment = loadExperiment(process.env, { model });
  const buffer = createBuffer({
    ...experiment, participants: { a: nameA, b: nameB },
    reconstruct: input => client.reconstruct(input, experiment)
  });
  console.log(JSON.stringify({ type: 'experiment', experiment }));
  let active = null;
  function kick() {
    if (active) return;
    active = (async () => {
      while (await buffer.process()) console.log(JSON.stringify(buffer.snapshot()));
      if (buffer.snapshot().error) console.log(JSON.stringify(buffer.snapshot()));
    })().finally(() => { active = null; });
  }
  for await (const event of replayTranscript(data, { speed: Number(speed), count: Number(count), interval: experiment.intervalSeconds })) {
    if (event.type === 'final') { buffer.append(event.words); kick(); }
  }
  await active;
  while (await buffer.process({ force: true })) console.log(JSON.stringify(buffer.snapshot()));
  const final = buffer.snapshot();
  console.log(JSON.stringify({ type: 'end', ...final }));
  if (final.error || final.cards.at(-1)?.wordEnd !== final.words.at(-1)?.[0]) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
