'use strict';

const { setTimeout: sleep } = require('node:timers/promises');

function transcriptWords(data) {
  const words = Array.isArray(data?.words) && data.words.length ? data.words :
    (data?.segments || []).flatMap(segment => segment.words || []);
  if (!words.length) throw new Error('Transcript contains no words');
  let previousEnd = 0;
  return words.map((word, index) => {
    if (typeof word.word !== 'string' || !Number.isFinite(word.start) ||
        !Number.isFinite(word.end) || word.start < 0 || word.end < word.start ||
        !(word.probability == null || (Number.isFinite(word.probability) &&
          word.probability >= 0 && word.probability <= 1)))
      throw new Error('Invalid transcript word at index ' + index);
    // Preserve overlapping timestamps; delivery deadlines must remain monotonic.
    previousEnd = Math.max(previousEnd, word.end);
    return { word: [index, word.word, word.start, word.end, word.probability ?? null],
      availableAt: previousEnd };
  });
}

async function* replayTranscript(data, {
  speed = 1, interval = 1, startWord = 0, count = Infinity,
  signal, now = () => performance.now(), wait = sleep
} = {}) {
  if (!Number.isFinite(speed) || speed <= 0 || !Number.isFinite(interval) || interval <= 0 ||
      !Number.isSafeInteger(startWord) || startWord < 0 ||
      !(count === Infinity || (Number.isSafeInteger(count) && count > 0)))
    throw new Error('Invalid replay options');
  const words = transcriptWords(data).slice(startWord, startWord + count);
  if (!words.length) throw new Error('No words in requested range');
  const origin = words[0].word[2];
  const started = now();
  let index = 0;
  let deadline = origin;
  while (index < words.length) {
    signal?.throwIfAborted();
    deadline = Math.min(Math.max(deadline + interval, words[index].availableAt),
      words[words.length - 1].availableAt);
    const delay = started + (deadline - origin) * 1000 / speed - now();
    if (delay > 0) await wait(delay, undefined, { signal });
    signal?.throwIfAborted();
    const batch = [];
    while (index < words.length && words[index].availableAt <= deadline)
      batch.push(words[index++].word);
    if (batch.length) yield { type: 'final', words: batch, elapsed: deadline - origin };
  }
  yield { type: 'end', elapsed: deadline - origin };
}

module.exports = { transcriptWords, replayTranscript };
