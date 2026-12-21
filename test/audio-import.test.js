'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = vm.createContext({ AUDIO_QUOTA: 512 * 1024 * 1024, FILE_SAMPLE_RATE: 16000 });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../client/js/10-audio-import.js'), 'utf8') +
  '\nthis.api = { planAudioImport, startFromTime, startFromDate, lengthText: ms => ms };', context);
const { planAudioImport, startFromTime, startFromDate } = context.api;
const plan = entries => JSON.parse(JSON.stringify(planAudioImport(entries)));
const at = (day, h, m, s = 0) => new Date(2026, 11, day, h, m, s).getTime();
const min = 60000;

test('files follow each other until one has a start of its own', () => {
  const files = [{ duration: 30 * min, start: at(20, 23, 45) }, { duration: 10 * min, start: null },
    { duration: 5 * min, start: at(21, 0, 40) }, { duration: min, start: null }];
  const p = plan(files);
  assert.deepEqual(p.map(x => x.start), [at(20, 23, 45), at(21, 0, 15), at(21, 0, 40), at(21, 0, 45)]);
  assert.deepEqual(p.map(x => x.auto), [false, true, false, true]);
  assert.deepEqual(p.map(x => x.gap), [0, 0, 15 * min, 0]);
  // a change moves the files that follow, but not the one that was set
  files[0].start += 5 * min;
  assert.deepEqual(plan(files).map(x => x.start), [at(20, 23, 50), at(21, 0, 20), at(21, 0, 40), at(21, 0, 45)]);
  files[2].start = null;
  assert.equal(plan(files)[2].start, at(21, 0, 30), 'reset: it follows again');
});

test('files before the first known start are counted back from it, without any start all stay relative', () => {
  const files = [{ duration: 10 * min, start: null }, { duration: 5 * min, start: null }, { duration: min, start: at(20, 12, 0) }];
  assert.deepEqual(plan(files).map(x => x.start), [at(20, 11, 45), at(20, 11, 55), at(20, 12, 0)]);
  files[2].start = null;
  assert.deepEqual(plan(files).map(x => [x.start, x.offset]), [[null, 0], [null, 10 * min], [null, 15 * min]]);
});

test('an overlap shows as a negative pause', () => {
  assert.equal(plan([{ duration: 10 * min, start: at(20, 12, 0) }, { duration: min, start: at(20, 12, 8) }])[1].gap, -2 * min);
});

test('a picked time lands on the day of the file before, or after midnight on the next', () => {
  assert.equal(startFromTime('23:55:10', at(20, 23, 50)), at(20, 23, 55, 10));
  assert.equal(startFromTime('00:10', at(20, 23, 50)), at(21, 0, 10));
  assert.equal(startFromTime('23:40', at(20, 23, 50)), at(20, 23, 40), 'an overlap stays an overlap');
  assert.equal(startFromDate('2026-12-24', at(20, 23, 50, 5)), at(24, 23, 50, 5));
});
