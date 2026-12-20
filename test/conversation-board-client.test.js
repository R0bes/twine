'use strict';
// Exercise the real render functions without a browser or server.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = name => fs.readFileSync(path.join(__dirname, '../client/js', name), 'utf8');

function renderer() {
  const snippets = {};
  const frame = {
    console, window: { innerHeight: 1000 },
    document: {
      body: {},
      createElement: () => ({ getContext: () => ({}) }),
      addEventListener() {},
      querySelector: selector => selector === '#now-card' ? null : selector
    },
    getComputedStyle: () => ({}), addEventListener() {},
    snippets
  };
  vm.createContext(frame);
  const run = text => vm.runInContext(text, frame);
  run(source('00-colors.js'));
  run(source('01-icons.js'));
  run(source('02-helpers.js'));
  run(source('03-state.js'));
  run(source('07-agreement-primitive.js'));
  run(source('09-derived.js'));
  run(source('10-drafts.js'));
  run(source('10-render-cards.js'));
  run(`
    me = 'a';
    people = { a: {n: 'Robin', c: '#a7207b'}, b: {n: 'Koa', c: '#254bb2'} };
    let spk = null, hvKeep = null, refFocus = null, roleOpen = false, histOpen = null, cmOpen = false, whenOpen = {};
    const LIST = /^not a list$/;
    const sourceAudioButton = () => '<button data-act="sourceAudio">audio</button>';
    function syncTranscriptionCard() {}
    function apply() {}
    function listRefs() { return ''; }
    function needMe() { return true; }
    function begin() {}
    function commit() {}
    function patch(id, change) { items.set(id, {...items.get(id), ...change}); }
    function render() { renderFlow(); }
    morph = (el, html) => snippets[el] = html;
    const record = (ord, wordStart, by, draft) => ({
      type: 'card', ord, by, draft, text: 'Text ' + ord, mode: 'flow',
      source: { recordingId: 'recording', wordStart, wordEnd: wordStart }
    });
    items.set('c1', record(1, 0, 'a', false));
    items.set('c2', record(2, 1, 'a', true));
    items.set('c3', record(3, 2, 'b', true));
    items.set('c4', record(4, 3, 'b', false));
    items.set('comment', {type: 'cmt', on: 'c1', by: 'b', text: 'Note'});
    renderFlow();
  `);
  return { run, snippets };
}

test('timeline separates drafts, keeps the composer last and puts compact actions at both ends', () => {
  const { snippets, run } = renderer();
  const html = snippets['#flow'];
  const draftArea = html.indexOf('class="draft-area"');
  assert.ok(html.indexOf('data-id="c1" data-ord') < html.indexOf('data-id="c4" data-ord'));
  assert.ok(html.indexOf('data-id="c4" data-ord') < draftArea);
  assert.ok(html.indexOf('data-id="c2" data-ord') > draftArea);
  assert.ok(html.indexOf('id="now-card"') > html.indexOf('toolbar-bottom'));
  assert.equal((html.match(/data-act="draftSwap"/g) || []).length, 2);
  assert.equal((html.match(/data-act="draftAcceptAll"/g) || []).length, 2);
  assert.match(html, /class="draft-join" data-id="c3"><button class="mini join"/);
  assert.doesNotMatch(html, /class="grip|data-act="ins"/);
  run("acceptDrafts(['c2'])");
  assert.ok(snippets['#flow'].indexOf('data-id="c2" data-ord') < snippets['#flow'].indexOf('data-id="c4" data-ord'));
});

test('speaker controls expose the other speaker, and comments are linked to the selected card', () => {
  const { snippets, run } = renderer();
  assert.match(snippets['#flow'], /--speaker:#a7207b;--next-speaker:#254bb2" data-next-initial="K"/);
  assert.match(snippets['#flow'], /--speaker:#254bb2;--next-speaker:#a7207b" data-next-initial="R"/);
  assert.match(snippets['#flow'], /data-act="copyCardLink" data-id="c1"/);
  run("sel = 'c1'; cmOpen = true; renderFlow()");
  assert.match(snippets['#flow'], /class="pl card-comments"/);
  assert.match(snippets['#flow'], /data-key="cm" data-cm="c1"/);
  assert.match(snippets['#flow'], />Note</);
});
