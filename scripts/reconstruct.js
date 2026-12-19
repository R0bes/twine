'use strict';
const fs = require('node:fs/promises');
const { createReconstructor, DEFAULT_PROMPT } = require('../server/reconstruction');

async function main(args) {
  const client = createReconstructor();
  if (args.length === 1 && args[0] === '--models') {
    console.log((await client.models()).join('\n'));
    return;
  }
  const [file, model, startArg = '0', countArg = '120', nameA = 'A', nameB = 'B'] = args;
  const start = Number(startArg), count = Number(countArg);
  if (!file || !model || !Number.isSafeInteger(start) || start < 0 ||
      !Number.isSafeInteger(count) || count < 1 || count > 2000) {
    throw new Error('Usage: node scripts/reconstruct.js <transcript.json> <model> [startWord=0] [count=120] [nameA] [nameB]');
  }
  const data = JSON.parse(await fs.readFile(file, 'utf8'));
  const words = Array.isArray(data.words) && data.words.length ? data.words :
    (data.segments || []).flatMap(segment => segment.words || []);
  if (start >= words.length) throw new Error('No words at requested offset');
  const input = {
    participants: { a: nameA, b: nameB },
    context: [],
    words: words.slice(start, start + count).map((word, i) =>
      [start + i, word.word, word.start, word.end, word.probability ?? null])
  };
  const prompt = process.env.OLLAMA_PROMPT_FILE ?
    await fs.readFile(process.env.OLLAMA_PROMPT_FILE, 'utf8') : DEFAULT_PROMPT;
  const result = await client.reconstruct(input, { model, prompt });
  console.log(JSON.stringify({ model, input, result }, null, 2));
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { main };
