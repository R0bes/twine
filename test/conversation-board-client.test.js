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
  run(source('08-time-resolution.js'));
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

test('fixed source times are read-only and history appears only in the selected card', () => {
  const { snippets, run } = renderer();
  run(`items.get('c1').when = {d: '2026-12-20', tm: '10:00'};
       items.get('c1').hist = [{text: 'Earlier', by: 'a', ts: 1}];
       renderFlow()`);
  assert.doesNotMatch(snippets['#flow'], /data-act="histo"/);
  run("sel = 'c1'; whenOpen = {d: true, t: true}; renderFlow()");
  assert.doesNotMatch(snippets['#flow'], /data-act="(?:when|cal|clock)"/);
  assert.match(snippets['#flow'], /revision-footer/);
  run("histOpen = 'c1'; renderFlow()");
  assert.match(snippets['#flow'], /Earlier/);
  run(`cur = 'board'; let tr = {board: cur, state: {id: 'recording'}, timings: {'0-0': {ts: 1000000, elapsedMs: 0}}};
       times = resolveTimes()`);
  assert.equal(run("times.get('c1').ts"), 1000000, 'recorded timestamp wins over old manual override');
  run(`items.set('manual', {type: 'card', by: 'a', text: 'Manual', mode: 'flow', ord: 8});
       sel = 'manual'; whenOpen = {}; renderFlow()`);
  assert.match(snippets['#flow'], /data-act="when" data-f="d"/);
});

test('switching comment layout retains the comment data and leaves the input available', () => {
  const { snippets, run } = renderer();
  run("items.set('reply', {type: 'cmt', on: 'comment', by: 'a', text: 'Reply'}); sel = 'c1'; cmOpen = true; renderFlow()");
  assert.match(snippets['#flow'], />Reply</);
  run("sideComments = true; renderFlow()");
  assert.doesNotMatch(snippets['#flow'], /class="pl card-comments"/);
  assert.match(snippets['#flow'], /data-key="cm" data-cm="c1"/);
  assert.equal(run("byType('cmt').length"), 2);
});

test('side renderer keeps green insights visible independently of human comment layout', () => {
  const { run } = renderer();
  run(source('12-render-comments-beside-cards.js'));
  run(`
    const mockBox = {children: [], appendChild(el) { this.children.push(el); }, set innerHTML(_) { this.children = []; }};
    document.querySelector = s => s === '#cmts' ? mockBox : s;
    document.createElement = () => ({style: {setProperty(k, v) { this[k] = v; }}, dataset: {}, offsetHeight: 40});
    document.createElementNS = () => ({setAttribute() {}, innerHTML: ''});
    const anchorRect = id => items.get(id)?.type === 'card' ? {x: 120, y: id === 'c1' ? 100 : 200, w: 200, h: 40} : null;
    items.set('meta', {type: 'meta', origin: 'buddy', text: 'Insight', cardIds: ['c1', 'c4'], px: 350, py: 300});
    renderComments();
  `);
  assert.equal(run("mockBox.children.length"), 2, 'only SVG and independent meta note are visible inline');
  assert.match(run("mockBox.children[1].className"), /meta-note/);
  assert.match(run("mockBox.children[1].innerHTML"), /Buddy/);
  assert.equal(run("mockBox.children[1].style.left"), '350px');
  assert.equal(run("cmtAnch.get('meta').length"), 2);
  assert.equal(run("(mockBox.children[0].innerHTML.match(/data-teth=\"meta\"/g) || []).length"), 2);
  run("sideComments = true; renderComments()");
  assert.equal(run("mockBox.children.length"), 3, 'human comments gain a side note; meta note remains');
});

test('direct-link URLs emit c and accept the legacy card parameter', () => {
  const pages = fs.readFileSync(path.join(__dirname, '../client/start.html'), 'utf8');
  assert.match(pages, /get\('c'\) \|\| new URLSearchParams\(location.search\).get\('card'\)/);
  assert.doesNotMatch(pages, /'&card='/);
  assert.match(source('25-boards-and-data.js'), /get\('c'\) \|\| new URLSearchParams\(location.search\).get\('card'\)/);
  assert.match(source('20-events-clicks.js'), /url.searchParams.set\('c', id\)/);
});
