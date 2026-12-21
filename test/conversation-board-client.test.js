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
      querySelector: selector => selector === '#now-card' ? null : selector === '#world'
        ? { querySelectorAll: () => [], querySelector: () => null } : selector
    },
    getComputedStyle: () => ({}), addEventListener() {}, CSS: { escape: s => s },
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
  run(source('12-meta-objects.js'));
  run(`
    me = 'a';
    people = { a: {n: 'Robin', c: '#a7207b'}, b: {n: 'Koa', c: '#254bb2'} };
    let spk = null, hvKeep = null, refFocus = null, roleOpen = false, histOpen = null, cmOpen = false, whenOpen = {};
    const LIST = /^not a list$/;
    const proposalFor = () => null, navShown = new Set();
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
    items.set('comment', {type: 'meta', origin: 'human', kind: 'kommentar', no: 1, refs: ['c1'], by: 'b', text: 'Note'});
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
  assert.match(snippets['#flow'], /data-key="cm" data-cm="c1"/);
  assert.match(snippets['#flow'], /data-id="c1" title="Kommentieren"[^>]*>.*?<b class="cnt">1</);
  assert.doesNotMatch(snippets['#flow'], /card-notes/, 'what stands beside the card is not repeated in it');
  run("document.querySelector = s => s.startsWith('#cmts .cb') || s === '#now-card' ? null : s; renderFlow()");
  assert.match(snippets['#flow'], /card-notes.*data-id="comment"/s, 'a note that is filtered out can still be reached');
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

test('notes about cards, about notes and about the whole conversation are drawn beside the board', () => {
  const { run } = renderer();
  run(`
    const mockBox = {children: [], classList: {toggle() {}}, prepend(el) { this.children.unshift(el); }, querySelector() { return this.children[0]; },
      insertBefore(el, at) {
        this.children = this.children.filter(x => x !== el);
        this.children.splice(at ? this.children.indexOf(at) : this.children.length, 0, el);
        el.remove = () => { this.children = this.children.filter(x => x !== el); };
      }, get lastChild() { return this.children.at(-1); }};
    document.querySelector = s => s === '#cmts' ? mockBox : null;
    document.createElement = () => ({style: {setProperty(k, v) { this[k] = v; }}, dataset: {}, offsetHeight: 40, classList: {contains: () => false}});
    document.createElementNS = () => ({setAttribute() {}, innerHTML: '', dataset: {}});
    const anchorRect = id => items.get(id)?.type === 'card' ? {x: 120, y: id === 'c1' ? 100 : 200, w: 800, h: 40} : null;
    cur = 'board';
    items.set('meta', {type: 'meta', origin: 'buddy', kind: 'hypothese', text: 'Insight about K9', refs: ['c1', 'c4'], px: 350, py: 300, ts: 1, no: 2, group: 'g'});
    items.set('reply', {type: 'meta', origin: 'human', kind: 'kommentar', by: 'a', text: 'Reply', refs: ['comment'], ts: 2, no: 3});
    items.set('all', {type: 'meta', origin: 'buddy', kind: 'erkenntnis', text: 'Overall', refs: [], ts: 1, no: 4, group: 'g'});
    items.set('g', {type: 'group', origin: 'buddy', title: 'Analysis', ts: 1, no: 1});
    const box = id => mockBox.children.find(el => el.dataset?.cmt === id);
    renderComments();
  `);
  const at = id => run(`[parseFloat(box('${id}').style.left), parseFloat(box('${id}').style.top)]`).join();
  assert.equal(run('mockBox.children.length'), 6, 'lines, title and four notes');
  assert.match(run("box('meta').className"), /meta-note/);
  assert.match(run("box('meta').innerHTML"), /Hypothese/);
  assert.equal(at('meta'), '350,300', 'placed by hand');
  assert.equal(run("cmtAnch.get('meta').length"), 2);
  const right = run('FX + FW + 24');
  assert.equal(at('comment'), `${right},100`, 'level with its card');
  assert.equal(at('reply'), `${right + 24},146`, 'below what it answers');
  const [gx, gy] = at('g').split(',').map(Number), [ax, ay] = at('all').split(',').map(Number);
  assert.deepEqual([ax, ay], [gx, gy + 46], 'without a card it stands under the title of its analysis');
  // filters hide, nothing is deleted; the selected note is always there
  run("setMetaView({kind: ['hypothese']}); renderComments()");
  assert.equal(run("!!box('meta') && !box('comment') && !box('all')"), true);
  run("sel = 'comment'; renderComments()");
  assert.equal(run("!!box('comment') && !!box('reply')"), true);
  run("sel = null; setMetaView({kind: [], hide: ['g']}); renderComments()");
  assert.equal(run("!box('g') && !box('meta') && !!box('comment')"), true);
  run("setMetaView({hide: [], fold: ['g']}); renderComments()");
  assert.equal(run("!!box('g') && !box('meta')"), true);
  assert.equal(run("byType('meta').length"), 4);
  assert.equal(run("findByNo('m2') + findByNo('A1') + findByNo('K99')"), 'metagnull');
});

test('automatic placement: near, without overlap, on both sides, and later notes never move earlier ones', () => {
  const { run } = renderer();
  const place = (n, extra = '') => JSON.parse(run(`JSON.stringify([...layoutNotes(
    Array.from({length: ${n}}, (_, i) => ({id: 'n' + i, h: 60 + (i * 37) % 90, ideal: 100 + (i * 53) % 400}))${extra}, {left: 0, right: 1000})])`));
  const many = place(24), h = i => 60 + (i * 37) % 90;
  for (const [i, [, a]] of many.entries()) for (const [j, [, b]] of many.entries())
    if (i < j && Math.abs(a.x - b.x) < 254) assert.ok(a.y + h(i) <= b.y || b.y + h(j) <= a.y, `${i} and ${j} overlap`);
  assert.ok(new Set(many.map(([, p]) => p.x)).size >= 3, 'several columns');
  assert.ok(many.some(([, p]) => p.x < 0) && many.some(([, p]) => p.x >= 1000), 'both sides');
  assert.ok(many.every(([, p], i) => Math.abs(p.y - (100 + (i * 53) % 400)) < 700), 'close to the card');
  assert.deepEqual(many.slice(0, 10), place(10), 'more notes leave the first ones where they are');
  assert.deepEqual(place(24), many, 'the same every time');
  const fixed = place(6, ".concat({id: 'hand', h: 300, ideal: 0, fixed: {x: 990, y: 100}})");
  assert.deepEqual(fixed.find(([id]) => id === 'hand')[1], { x: 990, y: 100 });
  assert.ok(fixed.filter(([id, p]) => id !== 'hand' && p.x === 1000).every(([, p]) => p.y >= 410 || p.y < 40), 'space around it is respected');
});

test('direct-link URLs emit c and accept the legacy card parameter', () => {
  const pages = fs.readFileSync(path.join(__dirname, '../client/start.html'), 'utf8');
  assert.match(pages, /get\('c'\) \|\| new URLSearchParams\(location.search\).get\('card'\)/);
  assert.doesNotMatch(pages, /'&card='/);
  assert.match(source('25-boards-and-data.js'), /get\('c'\) \|\| new URLSearchParams\(location.search\).get\('card'\)/);
  assert.match(source('20-events-clicks.js'), /url.searchParams.set\('c', id\)/);
});
