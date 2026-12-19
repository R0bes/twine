'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { replayTranscript, transcriptWords } = require('../server/replay');

const data = { words: [
  { word: 'Hello', start: 0, end: 0.4, probability: 0.9 },
  { word: 'there', start: 0.4, end: 0.8, probability: 0.8 },
  { word: 'Yes', start: 3, end: 3.4, probability: 0.9 }
] };

async function collect(options = {}) {
  let clock = 0;
  const events = [];
  for await (const event of replayTranscript(data, {
    speed: 10, now: () => clock, wait: async ms => { clock += ms; }, ...options
  })) events.push(event);
  return { events, clock };
}

test('replays every word once and preserves silence and timestamps', async () => {
  const { events, clock } = await collect();
  assert.deepEqual(events.filter(e => e.type === 'final').flatMap(e => e.words),
    transcriptWords(data).map(w => w.word));
  assert.equal(events.at(-1).type, 'end');
  assert.equal(clock, 340);
});

test('preserves original indices when replaying an excerpt', async () => {
  const { events } = await collect({ startWord: 1, count: 1 });
  assert.equal(events[0].words[0][0], 1);
  assert.equal(events[0].words[0][2], 0.4);
});

test('rejects invalid input and supports segment fallback', async () => {
  assert.throws(() => transcriptWords({ words: [] }));
  assert.deepEqual(transcriptWords({ segments: [data] }), transcriptWords(data));
  await assert.rejects(collect({ speed: 0 }), /Invalid replay options/);
});

test('stops on cancellation', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(collect({ signal: controller.signal }), { name: 'AbortError' });
});
