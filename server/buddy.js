'use strict';
/* Exchange with Twine Buddy (an external chat), and the recording rounds of a board.

   out: the whole board plus the transcripts that are not worked in yet ("twine-buddy-exchange")
   in:  only what Buddy added, changed or deleted ("twine-buddy-changes"), applied to the same board

   The exchange format is not the storage format: it is kept small for a language model. Entries go by their
   permanent numbers (K12 card, R3 reference, M7 meta object, A2 analysis; see meta-objects.js), which are the same
   in every exchange and on the board. Highlights stand in the card text as ⟨word⟩, so nobody has to count
   characters; the few that something points to are called H1, H2, … within one exchange.

   Everything here is kept in <board>.buddy.json, next to the board and out of reach of the websocket:
   { rounds, exchanges: { id: { hashes, added, own, alias, inline } }, state, settings, undo, history } */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { cardTimes, free } = require('./times');
const { OPTIONS, DEFAULTS, cleanSettings, fillPrompt } = require('./buddy-settings');
const { PREFIX, KINDS, PRIOS, label, upgradeItem } = require('./meta-objects');

const MAX_FILE_BYTES = 30 * 1024 * 1024;
const MAX_EXCHANGES = 20;
const MAX_HISTORY = 200; // as many steps as the browser can take back
const MAX_CHANGES = 5000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (status, error) => ({ status, error });
const rnd = () => crypto.randomBytes(8).toString('hex');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const stable = v =>
  Array.isArray(v)
    ? `[${v.map(stable).join(',')}]`
    : isObj(v)
      ? `{${Object.keys(v)
          .sort()
          .map(k => JSON.stringify(k) + ':' + stable(v[k]))
          .join(',')}}`
      : (JSON.stringify(v) ?? 'null');
// Legacy agreement votes and automatically inferred recording times are excluded from conflict detection.
// Numbers and the place of a note on the board say nothing about its content.
const hashOf = ({ acc, when, no, px, py, ...item }) => sha(stable(free(when) ? item : { ...item, when })).slice(0, 16);

const text = max => v => typeof v === 'string' && v.length <= max;
const finite = v => typeof v === 'number' && Number.isFinite(v);
const person = v => v === 'a' || v === 'b';
const color = v => typeof v === 'string' && /^(#[0-9a-f]{6})?$/i.test(v);
const end = v => isObj(v) && typeof v.id === 'string' && ID.test(v.id);
const COMMON = { by: person, ts: finite };
// what Buddy may set, per item type. Approvals, versions and history are never taken from outside.
const FIELDS = {
  card: {
    ...COMMON,
    role: v => ['', 'frage', 'antwort', 'wunsch', 'reaktion', 'regel', 'zeitpunkt', 'abschnitt'].includes(v),
    title: text(300),
    text: text(20000),
    when: v => isObj(v) && JSON.stringify(v).length < 200,
    mode: v => v === 'flow',
    ord: finite,
    endOrd: finite,
    color,
    flags: v => Array.isArray(v) && v.every(f => ['wichtig', 'schluessel', 'merken', 'klaeren'].includes(f))
  },
  ref: {
    ...COMMON,
    src: end,
    dst: end,
    kind: v => v === '' || v === 'ans',
    label: text(300),
    bi: v => v === true || v === false,
    c: finite
  },
  meta: {
    kind: v => KINDS.includes(v),
    text: v => text(20000)(v) && !!v.trim(),
    refs: v => Array.isArray(v) && v.length <= 30 && v.every(id => typeof id === 'string' && ID.test(id)),
    tags: v => Array.isArray(v) && v.length <= 12 && v.every(t => typeof t === 'string' && t.trim() && t.length <= 40),
    prio: v => PRIOS.includes(v),
    group: v => typeof v === 'string' && ID.test(v)
  },
  hl: { ...COMMON, on: v => typeof v === 'string' && ID.test(v), s: finite, e: finite, quote: text(2000), c: finite }
};
// Changes to these fields create a new revision.
const VERSIONED = ['title', 'text', 'when', 'role', 'label', 'by', 'flags'];

// The initial prompt has exactly one source, buddy-prompt.md; the settings of the board are filled in.
const PROMPT = fs.readFileSync(path.join(__dirname, 'buddy-prompt.md'), 'utf8').replace(/^<!--[\s\S]*?-->\s*/, '').trim();

/* ---------- highlights as ⟨…⟩ in the text ---------- */
// marks may lie inside one another, they may not cross; a bracket without a partner stays in the text
function parseMarks(marked) {
  const tokens = [...marked.matchAll(/⟨(?:([0-5]):)?|⟩/g)],
    open = [],
    paired = new Set();
  for (const t of tokens)
    if (t[0] !== '⟩') open.push(t);
    else if (open.length) paired.add(open.pop()).add(t);
  const marks = [],
    stack = [];
  let text = '',
    at = 0;
  for (const t of tokens) {
    if (!paired.has(t)) continue;
    text += marked.slice(at, t.index);
    at = t.index + t[0].length;
    if (t[0] !== '⟩') stack.push({ s: text.length, c: Number(t[1] || 0) });
    else {
      const { s, c } = stack.pop();
      if (text.length > s) marks.push({ s, e: text.length, c, quote: text.slice(s) });
    }
  }
  return { text: text + marked.slice(at), marks: marks.sort((a, b) => a.s - b.s || b.e - a.e) };
}
// expects marks that do not cross, the outer one first
function writeMarks(text, marks) {
  let out = '',
    at = 0;
  const ends = [],
    upTo = pos => {
      while (ends.length && ends[ends.length - 1] <= pos) {
        const e = ends.pop();
        out += text.slice(at, e) + '⟩';
        at = e;
      }
    };
  for (const m of marks) {
    upTo(m.s);
    out += text.slice(at, m.s) + `⟨${m.c ? m.c + ':' : ''}`;
    at = m.s;
    ends.push(m.e);
  }
  upTo(text.length);
  return out + text.slice(at);
}
const crosses = (a, b) => (a.s < b.s && b.s < a.e && a.e < b.e) || (b.s < a.s && a.s < b.e && b.e < a.e);
const markKey = m => `${m.s}-${m.e}-${m.c}`;

// audiopsy's verbose_json (and the merged files made from it); words may sit at the top or in the segments
function readTranscript(data) {
  const raw = Array.isArray(data.words)
    ? data.words
    : (Array.isArray(data.segments) ? data.segments : []).flatMap(s => (s && s.words) || []);
  const words = raw
    .filter(w => w && typeof w.word === 'string' && finite(w.start) && finite(w.end))
    .map(w => [w.word.trim(), w.start, w.end, finite(w.probability) ? Math.round(w.probability * 1000) / 1000 : null]);
  if (!words.length || words.length !== raw.length) return null;
  return {
    language: typeof data.language === 'string' ? data.language.slice(0, 10) : '',
    model: typeof data.model === 'string' ? data.model.slice(0, 40) : '',
    duration: finite(data.duration) ? data.duration : words[words.length - 1][2],
    words
  };
}

function load(file) {
  try {
    const d = { rounds: [], exchanges: {}, state: {}, undo: null, history: {}, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
    // earlier imports can still be taken back after their notes became meta objects
    for (const entry of [d.undo, ...Object.values(d.history)])
      for (const o of entry?.ops || []) for (const side of ['before', 'after']) if (o[side]) o[side] = upgradeItem(o[side]);
    return d;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return { rounds: [], exchanges: {}, state: {}, undo: null, history: {} };
  }
}
function save(file, data) {
  const raw = JSON.stringify(data);
  if (Buffer.byteLength(raw) > MAX_FILE_BYTES) return false;
  fs.writeFileSync(file + '.tmp', raw, { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
  return true;
}

const info = ({ words, ...r }) => ({ ...r, words: words.length });

// gives the cards the time at which they were said; returns how many changed
function stampCards(d, store) {
  const changes = cardTimes(d.rounds, [...itemsOf(store)]).map(([id, when]) => [
    'items/' + id,
    { ...store.get('items/' + id), when }
  ]);
  if (!changes.length) return 0;
  store.batch(changes);
  // so that taking the last import back still recognises its own entries
  for (const [path, doc] of changes) for (const o of d.undo?.ops || []) if (o.path === path && o.after) o.after = doc;
  return changes.length;
}

const localTime = v =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) && !isNaN(Date.parse(v + 'Z'));

const settingsOf = d => cleanSettings(d.settings, { ...DEFAULTS, rev: d.settings?.rev || 0 });

function status(file) {
  const d = load(file), settings = settingsOf(d);
  return { status: 200, rounds: d.rounds.map(info), canUndo: !!d.undo, instructions: fillPrompt(PROMPT, settings), settings, options: OPTIONS };
}

/* `raw` may be a part of the settings. With `answered`, the rev an answer was made for, they come from Buddy: they
   only count while nobody has changed the settings in Twine since that export. */
function changeSettings(file, raw, answered = null) {
  const d = load(file), before = settingsOf(d);
  if (answered !== null && answered !== before.rev) return { status: 200, settings: before, changed: false };
  const next = cleanSettings(raw, before), changed = stable(next) !== stable(before);
  if (changed) {
    next.rev++;
    d.settings = next;
    if (!save(file, d)) return fail(413, 'too_large');
  }
  return { status: 200, settings: next, changed };
}

function addRound(file, body) {
  const t = readTranscript(body);
  if (!t) return fail(400, 'bad_file');
  const d = load(file),
    digest = sha(JSON.stringify(t.words));
  if (d.rounds.some(r => r.digest === digest)) return fail(409, 'duplicate');
  const n = d.rounds.reduce((m, r) => Math.max(m, r.n), 0) + 1;
  const round = {
    id: 'round-' + rnd(),
    n,
    name: String(body.name || 'Runde ' + n).slice(0, 100),
    status: 'new',
    addedAt: new Date().toISOString(),
    digest,
    ...(localTime(body.startedAt) ? { startedAt: body.startedAt } : {}),
    ...t
  };
  d.rounds.push(round);
  if (!save(file, d)) return fail(413, 'too_large');
  return { status: 201, round: info(round) };
}

// send the words of a round along again (e.g. when the speakers turn out to be mixed up), or say when it began
function changeRound(file, store, rid, body) {
  const d = load(file),
    round = d.rounds.find(r => r.id === rid);
  if (!round) return fail(404, 'not_found');
  if (body.status === 'new') round.status = 'new';
  let timed = 0;
  if ('startedAt' in body) {
    if (body.startedAt && !localTime(body.startedAt)) return fail(400, 'bad_time');
    round.startedAt = body.startedAt || undefined;
    timed = stampCards(d, store);
  }
  save(file, d);
  return { status: 200, timed };
}

function removeRound(file, rid) {
  const d = load(file),
    n = d.rounds.length;
  d.rounds = d.rounds.filter(r => r.id !== rid);
  if (d.rounds.length === n) return fail(404, 'not_found');
  save(file, d);
  return { status: 200 };
}

const itemsOf = store => new Map(store.query('items').map(x => [x.id, x.data]));
// Proposals from a recording are not part of the conversation until somebody accepts them.
// The section that holds a recording together is a technical one, nobody sees it on the board.
const withoutDrafts = items => {
  const draft = id => !!items.get(id)?.draft || !!items.get(items.get(id)?.on)?.draft;
  const ofDraft = it => [it.on, it.src?.id, it.dst?.id].some(draft) || (it.refs?.length > 0 && it.refs.every(draft));
  return new Map([...items].filter(([, it]) => !it.draft && it.transcription !== true && !ofDraft(it)));
};

// empty values are left out of the exchange
const lean = o =>
  Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))
  );

function compact(items) {
  const alias = {},
    short = new Map(),
    counts = {},
    name = (prefix, id) => {
      const a = prefix + (counts[prefix] = (counts[prefix] || 0) + 1);
      alias[a] = id;
      short.set(id, a);
      return a;
    };
  const of = type =>
    [...items].filter(([, v]) => v.type === type).sort(([, a], [, b]) => (a.ord ?? a.ts ?? 0) - (b.ord ?? b.ts ?? 0));
  for (const type of Object.keys(PREFIX)) {
    const all = of(type);
    counts[PREFIX[type]] = all.reduce((max, [, it]) => Math.max(max, it.no || 0), 0);
    for (const [id, it] of all) if (label(it)) (alias[label(it)] = id), short.set(id, label(it));
    for (const [id, it] of all) if (!label(it)) name(PREFIX[type], id);
  }
  // a highlight that something points to needs a name of its own; the others live in the card text
  const pointedAt = new Set(
      [...items.values()].flatMap(x => (x.type === 'ref' ? [x.src?.id, x.dst?.id] : x.type === 'meta' ? x.refs || [] : []))
    ),
    inline = {},
    named = [];
  for (const [id, h] of of('hl').sort(([, a], [, b]) => a.s - b.s || b.e - a.e)) {
    const card = items.get(h.on),
      mine = (inline[h.on] ||= []),
      fits =
        card?.type === 'card' &&
        !pointedAt.has(id) &&
        String(card.text).slice(h.s, h.e) === h.quote &&
        !/[⟨⟩]/.test(card.text) &&
        !mine.some(x => crosses(x, h));
    if (fits) mine.push({ id, s: h.s, e: h.e, c: h.c || 0 });
    else {
      name('H', id);
      named.push(h);
    }
  }
  const ref = id => short.get(id) || id;
  const cards = of('card').map(([id, c]) =>
    lean({
      id: ref(id),
      by: c.by,
      role: c.role,
      title: c.title,
      text: writeMarks(String(c.text || ''), inline[id] || []),
      ord: c.ord,
      endOrd: c.endOrd,
      color: c.color,
      flags: c.flags,
      when: c.when && (c.when.d || c.when.tm) ? [c.when.d, c.when.tm].filter(Boolean).join(' ') : undefined,
    })
  );
  return {
    alias,
    inline,
    cards,
    links: of('ref').map(([id, r]) =>
      lean({
        id: ref(id),
        by: r.by,
        src: ref(r.src?.id),
        dst: ref(r.dst?.id),
        kind: r.kind,
        label: r.label,
        c: r.c || undefined,
      })
    ),
    marks: named.map(h => {
      const id = [...short].find(([real]) => items.get(real) === h)[1];
      return { id, on: ref(h.on), by: h.by, quote: h.quote, c: h.c };
    }),
    notes: of('meta').map(([id, n]) =>
      lean({
        id: ref(id),
        from: n.origin === 'buddy' ? 'buddy' : n.by || 'a',
        kind: n.kind,
        text: n.text,
        refs: (n.refs || []).filter(i => items.has(i)).map(ref),
        tags: n.tags,
        priority: n.prio,
        analysis: items.has(n.group) ? ref(n.group) : undefined
      })
    ),
    analyses: of('group').map(([id, g]) => ({ id: ref(id), title: g.title }))
  };
}

function exportBoard(file, store, id) {
  const d = load(file),
    settings = settingsOf(d),
    { title = '', date = '' } = store.get('boards/' + id) || {},
    items = withoutDrafts(itemsOf(store)),
    { alias, inline, ...content } = compact(items);
  const exchangeId = 'x-' + rnd();
  d.exchanges[exchangeId] = {
    hashes: Object.fromEntries([...items].map(([iid, it]) => [iid, hashOf(it)])),
    added: [],
    own: [],
    alias,
    inline: Object.fromEntries(Object.entries(inline).map(([card, m]) => [card, m.map(x => x.id)]))
  };
  for (const old of Object.keys(d.exchanges).slice(0, -MAX_EXCHANGES)) delete d.exchanges[old];
  if (!save(file, d)) return fail(413, 'too_large');
  return {
    status: 200,
    format: 'twine-buddy-exchange',
    version: 3,
    exchangeId,
    exportedAt: new Date().toISOString(),
    instructions: fillPrompt(PROMPT, settings),
    settings,
    board: { id, title, date },
    people: Object.fromEntries(Object.entries(store.get('meta/people') || {}).map(([k, p]) => [k, { n: p.n, c: p.c }])),
    ...content,
    // transcripts already worked in live on as cards; only the new ones travel
    rounds: d.rounds.map(({ digest, words, addedAt, ...r }) => (r.status === 'new' ? { ...r, words } : r)),
    buddy: { state: d.state }
  };
}

/* Buddy's answer, turned into plain item changes: real ids, and highlight entries from the ⟨…⟩ in the texts.
   Returns null if the file is not shaped like an answer. */
function expand(exchange, current, changes) {
  const list = (part, key) => {
    const v = part == null ? [] : (part[key] ?? []);
    return Array.isArray(v) ? v : null;
  };
  const add = { card: list(changes.add, 'cards'), ref: list(changes.add, 'links'), meta: list(changes.add, 'notes') },
    update = { card: list(changes.update, 'cards'), ref: list(changes.update, 'links'), meta: list(changes.update, 'notes') },
    del = changes.delete ?? [];
  const all = [...Object.values(add), ...Object.values(update), del];
  if (!all.every(Array.isArray) || all.reduce((n, x) => n + x.length, 0) > MAX_CHANGES) return null;
  const seen = all.slice(0, -1).flat().map(x => x && x.id).concat(del);
  if (new Set(seen).size !== seen.length) return { duplicate: true };

  // K12 and k12 are the same
  const known = a => [a, String(a).toUpperCase()].filter(k => Object.hasOwn(exchange.alias, k)).map(k => exchange.alias[k])[0];
  // new ids are made from the export's id, so reading the same answer twice finds its own entries again
  const fresh = new Map(
    [...add.card, ...add.ref, ...add.meta]
      .map(x => x && x.id)
      .filter(a => typeof a === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(a) && !known(a))
      .map(a => [a, `${changes.exchangeId}-${a}`])
  );
  const real = a => known(a) || fresh.get(a) || a;
  const out = { add: [], update: [], delete: del.map(real) },
    names = {},
    about = {},
    lost = [];
  for (const a of del) names[real(a)] = String(a);

  const convert = (type, raw) => {
    const x = { ...raw, id: real(raw.id), type };
    names[x.id] = raw.id;
    about[x.id] = raw.title || raw.text || raw.label;
    if (type === 'meta') {
      if (Array.isArray(x.refs)) x.refs = [...new Set(x.refs.map(a => (typeof a === 'string' ? real(a) : '')))];
      if ('priority' in x) x.prio = x.priority;
      if (typeof x.analysis === 'string') x.group = real(x.analysis);
    }
    if (type === 'ref') for (const k of ['src', 'dst']) if (typeof x[k] === 'string') x[k] = { id: real(x[k]) };
    return x;
  };
  const newMark = (card, by, m) => ({ type: 'hl', id: `${card}-m${markKey(m)}`, on: card, by, ...m });

  for (const type of ['card', 'ref', 'meta']) {
    for (const raw of add[type]) {
      if (!isObj(raw) || typeof raw.id !== 'string') {
        lost.push({ id: String(raw && raw.id), reason: 'invalid' });
        continue;
      }
      // an alias that is taken already stays as it is and is reported as such
      const x = convert(type, raw);
      if (type === 'card' && typeof x.text === 'string') {
        const { text, marks } = parseMarks(x.text);
        x.text = text;
        if (fresh.has(raw.id)) out.add.push(...marks.map(m => newMark(x.id, x.by, m)));
      }
      out.add.push(x);
    }
    for (const raw of update[type]) {
      if (!isObj(raw) || typeof raw.id !== 'string') {
        lost.push({ id: String(raw && raw.id), reason: 'invalid' });
        continue;
      }
      const x = convert(type, raw),
        old = current.get(x.id);
      delete x.type;
      if (type === 'card' && typeof x.text === 'string') {
        const { text, marks } = parseMarks(x.text);
        x.text = text;
        // the highlights follow the text, unless the card has changed since the export
        const same = old?.type === 'card' && (exchange.hashes[x.id] === hashOf(old) || old.text === text);
        if (same) {
          const have = new Map(
              [...current].filter(([, h]) => h.type === 'hl' && h.on === x.id).map(([hid, h]) => [markKey(h), hid])
            ),
            wanted = new Set(marks.map(markKey));
          for (const m of marks) if (!have.has(markKey(m))) out.add.push(newMark(x.id, x.by || old.by, m));
          for (const hid of exchange.inline[x.id] || [])
            if (current.has(hid) && !wanted.has(markKey(current.get(hid)))) out.delete.push(hid);
          // highlights that something points to move along with their words
          for (const [hid, h] of current) {
            if (h.type !== 'hl' || h.on !== x.id || (exchange.inline[x.id] || []).includes(hid)) continue;
            const s = text.indexOf(h.quote);
            if (s >= 0 && s !== h.s) out.update.push({ id: hid, s, e: s + h.quote.length });
          }
        }
      }
      out.update.push(x);
    }
  }
  return { items: out, names, about, lost, real };
}

const pick = (type, src) => {
  const out = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === 'id' || k === 'type') continue;
    if (!FIELDS[type][k]) continue;
    if (!FIELDS[type][k](v)) return null;
    out[k] = v;
  }
  return out;
};
const complete = (type, it) =>
  type === 'meta' ? !!it.text : type === 'card' ? person(it.by) : type === 'ref' ? person(it.by) && it.src && it.dst : person(it.by) && it.on;
const targets = it => (it.type === 'meta' ? it.refs || [] : it.type === 'ref' ? [it.src.id, it.dst.id] : it.type === 'hl' ? [it.on] : []);

/* What the changes file would do to the board as it is now. Nothing is written here.
   Entries that clash with what happened since the export are left out and listed. */
function plan(exchange, current, changes, boardId) {
  const next = new Map(current),
    skipped = [],
    conflicted = new Set(),
    added = [];
  let unchanged = 0;
  const skip = (id, reason) => {
    skipped.push({ id: String(id).slice(0, 64), reason });
    conflicted.add(id);
  };
  const touched = id => !exchange.hashes[id] || hashOf(current.get(id)) !== exchange.hashes[id];
  const { add = [], update = [], delete: del = [] } = changes.items;

  for (const raw of update) {
    const id = raw && raw.id,
      old = current.get(id);
    if (!old || !FIELDS[old.type]) {
      skip(id, 'missing');
      continue;
    }
    if (old.type === 'meta' && old.origin !== 'buddy') {
      skip(id, 'human');
      continue;
    }
    const fields = pick(old.type, raw);
    if (!fields) {
      skip(id, 'invalid');
      continue;
    }
    if (old.type === 'card' && (typeof old.source?.recordingId === 'string' || (old.when?.src && old.when.src === old.when.d + ' ' + old.when.tm) || (old.live && finite(old.ts) && !old.when?.d && !old.when?.tm))) {
      for (const key of ['when', 'ts', 'ord', 'mode', 'endOrd']) delete fields[key];
    }
    const diff = Object.keys(fields).filter(k => stable(old[k]) !== stable(fields[k]));
    if (!diff.length) unchanged++;
    else if (touched(id)) skip(id, 'changed');
    else {
      const it = { ...old, ...Object.fromEntries(diff.map(k => [k, fields[k]])), ai: true };
      if (old.type !== 'hl' && old.type !== 'meta' && diff.some(k => VERSIONED.includes(k))) {
        const v = old.v || 1;
        it.v = v + 1;
        it.eb = '';
        it.hist = [
          ...(Array.isArray(old.hist) ? old.hist : []),
          {
            title: old.title || '',
            text: old.text || '',
            when: old.when || {},
            role: old.role || '',
            flags: Array.isArray(old.flags) ? old.flags : [],
            label: old.label || '',
            dur: old.dur ?? null,
            v,
            by: old.eb || old.by,
            ts: Date.now()
          }
        ].slice(-40);
      }
      next.set(id, it);
    }
  }

  for (const raw of add) {
    const id = raw && raw.id,
      type = raw && raw.type;
    if (typeof id !== 'string' || !ID.test(id) || !Object.hasOwn(FIELDS, type)) {
      skip(id, 'invalid');
      continue;
    }
    const fields = pick(type, raw);
    if (!fields || !complete(type, fields)) {
      skip(id, 'invalid');
      continue;
    }
    const old = current.get(id);
    if (old) {
      if (old.type === type && Object.keys(fields).every(k => stable(old[k]) === stable(fields[k]))) unchanged++;
      else skip(id, 'exists');
      continue;
    }
    if (exchange.added.includes(id)) {
      skip(id, 'deleted_since');
      continue;
    }
    if (type === 'meta') {
      const reason = noteProblem(exchange, current, next, fields.refs || []);
      if (reason) {
        skip(id, reason);
        continue;
      }
      // the same observation once more, from a later analysis
      if ([...current.values(), ...next.values()].some(n => n.type === 'meta' && n.origin === 'buddy' && n.text === fields.text.trim() &&
          stable([...n.refs].sort()) === stable([...(fields.refs || [])].sort()))) {
        unchanged++;
        continue;
      }
      next.set(id, { type, bid: boardId, origin: 'buddy', kind: 'beobachtung', tags: [], prio: '', ts: Date.now(),
        ...fields, refs: fields.refs || [], text: fields.text.trim() });
      added.push(id);
      continue;
    }
    const it = { type, bid: boardId, ts: Date.now(), ...fields, ai: true };
    if (type === 'card')
      Object.assign(it, {
        role: it.role || '',
        title: it.title || '',
        text: it.text || '',
        mode: 'flow',
        v: 1
      });
    if (type === 'card' && !finite(it.ord)) {
      skip(id, 'invalid');
      continue;
    }
    if (type === 'ref') Object.assign(it, { kind: it.kind || '', label: it.label || '', v: 1 });
    next.set(id, it);
    added.push(id);
  }

  const dropped = new Set();
  for (const id of del) {
    const old = current.get(id);
    if (!old) unchanged++;
    else if (!FIELDS[old.type]) skip(id, 'invalid');
    else if (touched(id)) skip(id, 'changed');
    else if (old.type === 'meta' && old.origin !== 'buddy') skip(id, 'human');
    else if ([...current.values()].some(x => x.type === 'meta' && x.origin !== 'buddy' && x.refs.includes(id))) skip(id, 'commented');
    else {
      next.delete(id);
      dropped.add(id);
    }
  }
  // whatever hangs on a deleted entry goes with it, unless somebody has agreed to it
  for (const [id, it] of next)
    if ((it.type === 'ref' || it.type === 'hl') && targets(it).some(t => dropped.has(t))) next.delete(id);
    else if (it.type === 'meta' && targets(it).some(t => dropped.has(t))) next.set(id, { ...it, refs: it.refs.filter(t => !dropped.has(t)) });

  // new or changed links need both ends; highlights of a card that was left out would sit on the wrong text
  for (const [id, it] of next) {
    if (it === current.get(id) || !['ref', 'hl', 'meta'].includes(it.type)) continue;
    // a note may well refer to a card of which only a proposed change was left out
    if (targets(it).some(t => !next.has(t) || (it.type !== 'meta' && conflicted.has(t)))) {
      if (current.has(id)) next.set(id, current.get(id));
      else next.delete(id);
      skip(id, 'no_target');
    }
  }

  const ops = [];
  for (const [id, it] of next)
    if (it !== current.get(id)) ops.push({ path: 'items/' + id, before: current.get(id) || null, after: it });
  for (const [id, it] of current) if (!next.has(id)) ops.push({ path: 'items/' + id, before: it, after: null });
  return {
    ops,
    dropped,
    added,
    skipped,
    unchanged
  };
}

// Why a note cannot be taken over as it is, if so.
function noteProblem(exchange, current, next, refs) {
  for (const id of refs) {
    if (!next.has(id) || next.get(id).draft) return 'no_target';
    // corrected since the export: the analysis is about words that are no longer there
    if (current.get(id)?.type === 'card' && !(exchange.own || []).includes(id) && exchange.hashes[id] !== hashOf(current.get(id)))
      return 'stale';
  }
  return '';
}

/* The results of one answer belong together: they form a group of their own, unless Buddy continues an earlier
   analysis. The same answer always leads to the same group. */
function groupNotes(plan, changes, current, boardId, real) {
  const notes = plan.ops.filter(o => !o.before && o.after?.type === 'meta' && o.after.origin === 'buddy');
  if (!notes.length) return;
  const wanted = isObj(changes.analysis) ? changes.analysis : {};
  const earlier = typeof wanted.id === 'string' ? real(wanted.id) : '';
  const title = String(typeof wanted.title === 'string' && wanted.title.trim() ? wanted.title.trim() : 'Analyse').slice(0, 120);
  let id = current.get(earlier)?.type === 'group' ? earlier : '';
  if (!id) {
    id = `${changes.exchangeId}-a${sha(title).slice(0, 8)}`;
    if (!current.has(id)) {
      plan.ops.push({ path: 'items/' + id, before: null, after: { type: 'group', bid: boardId, origin: 'buddy', title, ts: Date.now() } });
      plan.added.push(id);
    }
  }
  for (const o of notes) if (current.get(o.after.group)?.type !== 'group') o.after.group = id;
}

/* Every entry a person can decide on. Highlights are decided with their card, and whatever disappears along with a
   deleted entry is decided with that one; `needs` are new entries that this one points to. */
function entriesOf(p, current, names) {
  const owner = o => {
    const id = o.path.slice(6), it = o.after || o.before;
    if (it.type === 'hl') return it.on;
    if (p.dropped.has(id)) return id;
    const gone = (o.before && targets(o.before).find(t => p.dropped.has(t))) || '';
    return gone && (!o.after || it.type === 'meta') ? gone : id;
  };
  const isNew = new Set(p.ops.filter(o => !o.before).map(o => o.path.slice(6)));
  const entries = new Map();
  for (const o of p.ops) {
    const it = o.after || o.before;
    if (it.type === 'group') continue;
    const key = (o.owner = owner(o));
    if (!entries.has(key)) entries.set(key, { key, needs: new Set(), changes: [] });
    const e = entries.get(key), id = o.path.slice(6);
    if (id === key) {
      Object.assign(e, { type: it.type, action: !o.before ? 'add' : o.after ? 'update' : 'delete' });
      if (o.after) e.item = o.after;
      if (o.before && o.after)
        for (const k of Object.keys(FIELDS[it.type])) if (stable(o.before[k]) !== stable(o.after[k]))
          e.changes.push({ field: k, before: o.before[k] ?? '', after: o.after[k] ?? '' });
      if (o.after) for (const t of targets(o.after)) if (isNew.has(t) && it.type !== 'hl') e.needs.add(t);
    } else if (it.type === 'hl') e.changes.push({ field: 'mark', before: o.before?.quote || '', after: o.after?.quote || '' });
  }
  return [...entries.values()].map(e => {
    const old = current.get(e.key), it = e.item || old || {};
    return { ...e, item: undefined, needs: [...e.needs], type: e.type || old?.type || 'card', action: e.action || 'update',
      id: label(old) || names[e.key] || '', by: it.by, origin: it.origin, kind: it.kind || it.role || '',
      about: String(it.title || it.text || it.label || '').slice(0, 2000), refs: targets(it).slice(0, 30) };
  });
}

// Only what was accepted, together with the new entries it needs.
function choose(p, entries, only) {
  const by = new Map(entries.map(e => [e.key, e])), keep = new Set();
  const take = key => {
    if (keep.has(key) || !by.has(key)) return;
    keep.add(key);
    by.get(key).needs.forEach(take);
  };
  only.forEach(take);
  const groups = new Set();
  p.ops = p.ops.filter(o => o.owner === undefined || keep.has(o.owner));
  for (const o of p.ops) if (o.after?.group) groups.add(o.after.group);
  p.ops = p.ops.filter(o => o.after?.type !== 'group' || groups.has(o.path.slice(6)));
  const ids = new Set(p.ops.map(o => o.path.slice(6)));
  p.added = p.added.filter(id => ids.has(id));
}
const summaryOf = ops => {
  const count = f => ops.filter(o => !['hl', 'group'].includes((o.after || o.before).type) && f(o)).length;
  return { add: count(o => !o.before), update: count(o => o.before && o.after), delete: count(o => !o.after) };
};

// Observations in the form of exchange version 2 and older: buddyState.insights with text and cardIds.
function insightPlan(raw, exchange, current, plan, boardId, exchangeId, legacy = false) {
  const notes = [], skipped = [];
  if (!Array.isArray(raw)) return { notes, skipped };
  const effective = new Map(current);
  for (const op of plan.ops) {
    const id = op.path.slice(6);
    if (op.after) effective.set(id, op.after);
    else effective.delete(id);
  }
  for (const [index, insight] of raw.slice(0, 100).entries()) {
    if (!isObj(insight) || typeof insight.text !== 'string' || !insight.text.trim() || insight.text.length > 20000 ||
        (insight.cardIds !== undefined && (!Array.isArray(insight.cardIds) || insight.cardIds.length > 30))) {
      skipped.push({ id: 'insight-' + (index + 1), reason: 'invalid', about: 'Buddy-Insight' });
      continue;
    }
    const original = insight.cardIds || [];
    const cardIds = [...new Set(original.map(key => {
      if (typeof key !== 'string') return null;
      const alias = [key, key.toUpperCase()].find(k => exchange && Object.hasOwn(exchange.alias, k));
      const real = alias ? exchange.alias[alias] :
        exchange && Object.hasOwn(exchange.hashes, key) ? key :
        exchangeId && /^n[A-Za-z0-9_-]{0,31}$/.test(key) ? exchangeId + '-' + key : null;
      if (!real || effective.get(real)?.type !== 'card' || effective.get(real).draft) return null;
      // A newer manual correction should be analysed with a fresh export.
      if (!legacy && current.has(real) && !(exchange.own || []).includes(real) && exchange.hashes[real] !== hashOf(current.get(real))) return null;
      return real;
    }))].filter(Boolean).sort();
    if (!legacy && original.length && cardIds.length < new Set(original).size) {
      skipped.push({ id: 'insight-' + (index + 1), reason: 'no_target', about: insight.text.slice(0, 40) });
      continue;
    }
    const text = insight.text.trim();
    const id = 'meta-' + sha(stable([text, cardIds])).slice(0, 32);
    if (effective.has(id) || (!legacy && exchange.added.includes(id))) continue;
    const note = { type: 'meta', bid: boardId, origin: 'buddy', kind: 'beobachtung', text, refs: cardIds, tags: [], prio: '', ts: Date.now() };
    effective.set(id, note);
    notes.push({ path: 'items/' + id, before: null, after: note });
  }
  if (raw.length > 100) skipped.push({ id: 'insights', reason: 'invalid', about: 'Weitere Buddy-Insights' });
  return { notes, skipped };
}

/* apply: write it, otherwise it is a preview. only: the keys of the entries that were accepted. While somebody goes
   through the proposals one by one, the rest of the answer (rounds, state) waits for the last decision: finish. */
function importChanges(file, store, id, changes, apply, { only = null, finish = !only } = {}) {
  if (!isObj(changes) || changes.format !== 'twine-buddy-changes' || ![2, 3].includes(changes.version))
    return fail(400, 'bad_file');
  if (changes.boardId !== id) return fail(409, 'other_board');
  const d = load(file),
    exchange = Object.hasOwn(d.exchanges, changes.exchangeId) ? d.exchanges[changes.exchangeId] : null;
  if (!exchange) return fail(409, 'unknown_exchange');

  const current = itemsOf(store),
    x = expand(exchange, current, changes);
  if (!x) return fail(400, 'bad_file');
  if (x.duplicate) return fail(400, 'duplicate_ids');
  const p = plan(exchange, current, x, id);
  const integrate = (finish && Array.isArray(changes.integratedRounds) ? changes.integratedRounds : []).filter(r =>
    d.rounds.some(x => x.id === r && x.status === 'new')
  );
  const incomingState = isObj(changes.buddyState) && !Array.isArray(changes.buddyState) && JSON.stringify(changes.buddyState).length < 200e3 ? changes.buddyState : {};
  // State is a patch, never a replacement. Accepted observations live as separate board metadata.
  let nextState = { ...d.state };
  for (const [key, value] of Object.entries(incomingState)) if (key !== 'insights') {
    Object.defineProperty(nextState, key, { value, enumerable: true, configurable: true, writable: true });
  }
  // Old accepted state-only observations are migrated during the next accepted import. Resolve aliases
  // only when the original exchange is still known, never against a newer card numbering.
  const prior = Object.values(d.history).reverse().find(e => e.applied && stable(e.afterState) === stable(d.state));
  const legacy = insightPlan(d.state.insights, d.exchanges[prior?.exchangeId], current, p, id, prior?.exchangeId, true);
  if (Array.isArray(d.state.insights) && !legacy.skipped.length) delete nextState.insights;
  p.ops.push(...legacy.notes);
  const addedInsights = insightPlan(incomingState.insights, exchange, current, p, id, changes.exchangeId);
  p.ops.push(...addedInsights.notes);
  const notes = [...legacy.notes, ...addedInsights.notes];
  p.added.push(...notes.map(o => o.path.slice(6)));
  groupNotes(p, changes, current, id, x.real);
  const entries = entriesOf(p, current, x.names);
  if (Array.isArray(only)) choose(p, entries, only);
  if (!finish) nextState = d.state;
  const stateChanged = stable(nextState) !== stable(d.state);
  const out = {
    status: 200,
    stateChanged,
    insights: p.ops.filter(o => !o.before && o.after?.type === 'meta').length,
    summary: summaryOf(p.ops),
    ...(apply ? {} : { entries }),
    // named as Buddy named them, with a bit of text to recognise them by
    skipped: [...x.lost, ...p.skipped]
      .filter(s => Object.hasOwn(x.names, s.id) || current.get(s.id)?.type !== 'hl')
      .map(s => {
        const it = current.get(s.id) || {};
        return {
          id: x.names[s.id] || s.id,
          reason: s.reason,
          about: String(it.title || it.text || it.label || x.about[s.id] || '').slice(0, 40)
        };
      }).concat(legacy.skipped, addedInsights.skipped),
    unchanged: p.unchanged,
    rounds: integrate.length
  };
  if (!apply) return out;
  if (!p.ops.length && !integrate.length && !stateChanged) return out;

  // the way back is written down before anything changes
  const historyId = rnd();
  const oldData = structuredClone(d);
  for (const o of p.ops) delete o.owner;
  d.undo = { ops: p.ops, rounds: integrate, state: d.state, historyId };
  const entry = d.history[historyId] = { ops: p.ops, rounds: integrate,
    beforeState: d.state, exchangeId: changes.exchangeId, added: p.added, applied: true };
  for (const key of Object.keys(d.history).slice(0, -MAX_HISTORY)) delete d.history[key];
  for (const r of d.rounds) if (integrate.includes(r.id)) r.status = 'integrated';
  d.state = nextState;
  entry.afterState = d.state;
  exchange.added = [...new Set([...exchange.added, ...p.added])];
  // What this exchange changed itself is no conflict for the rest of the same answer.
  exchange.own = [...new Set([...(exchange.own || []), ...p.ops.filter(o => o.after?.type === 'card').map(o => o.path.slice(6))])];
  if (!save(file, d)) return fail(413, 'too_large');
  try {
    store.batch(p.ops.map(o => [o.path, o.after]));
    if (stampCards(d, store)) save(file, d);
  } catch (e) {
    if (e.code !== 'quota' && e.code !== 'too_large') throw e;
    save(file, oldData);
    return fail(413, 'too_large');
  }
  return { ...out, historyId };
}

// Step a specific import, not whichever import another editor performed most recently.
function historyStep(file, store, id, action) {
  const d = load(file);
  const entry = typeof id === 'string' && Object.hasOwn(d.history, id) ? d.history[id] : null;
  if (!entry || !['undo', 'redo'].includes(action) || entry.applied !== (action === 'undo'))
    return fail(409, 'nothing_to_undo');
  const reversing = action === 'undo';
  const restore = [], changed = [], current = itemsOf(store);
  const expected = reversing ? 'after' : 'before', dest = reversing ? 'before' : 'after';
  for (const op of entry.ops) {
    const now = current.get(op.path.slice(6)) || null;
    // Do not overwrite another editor's changes.
    if (op[expected] ? now && hashOf(now) === hashOf(op[expected]) : !now) {
      restore.push([op.path, op[dest]]);
      // as it is now, with the number and the place it got meanwhile, in case the step is taken again
      if (now) op[expected] = now;
      changed.push(op);
    }
  }
  const kept = entry.ops.length - changed.length;
  entry.ops = changed;
  entry.applied = !reversing;
  const from = reversing ? 'integrated' : 'new', to = reversing ? 'new' : 'integrated';
  entry.rounds = entry.rounds.filter(id => d.rounds.some(r => r.id === id && r.status === from));
  for (const r of d.rounds) if (entry.rounds.includes(r.id)) r.status = to;
  const stateFrom = reversing ? entry.afterState : entry.beforeState;
  const stateTo = reversing ? entry.beforeState : entry.afterState;
  if (stable(d.state) === stable(stateFrom)) d.state = stateTo;
  else entry.beforeState = entry.afterState = d.state;
  const exchange = d.exchanges[entry.exchangeId];
  if (exchange) {
    const ids = new Set(changed.filter(o => !o.before && entry.added.includes(o.path.slice(6))).map(o => o.path.slice(6)));
    exchange.added = reversing ? exchange.added.filter(i => !ids.has(i)) : [...new Set([...exchange.added, ...ids])];
  }
  if (d.undo?.historyId === id) d.undo = null;
  try { store.batch(restore); }
  catch (e) { if (e.code === 'quota' || e.code === 'too_large') return fail(413, 'too_large'); throw e; }
  save(file, d);
  return { status: 200, restored: restore.length, kept };
}

// takes the last import back; entries that somebody has edited since stay as they are
function undo(file, store) {
  const d = load(file);
  if (!d.undo) return fail(409, 'nothing_to_undo');
  if (d.undo.historyId) return historyStep(file, store, d.undo.historyId, 'undo');
  const current = itemsOf(store),
    restore = [];
  let kept = 0;
  for (const o of d.undo.ops) {
    const now = current.get(o.path.slice(6)) || null;
    if (o.after ? now && hashOf(now) === hashOf(o.after) : !now) restore.push([o.path, o.before]);
    else kept++;
  }
  store.batch(restore);
  for (const r of d.rounds) if (d.undo.rounds.includes(r.id)) r.status = 'new';
  d.state = d.undo.state;
  // what was taken back may be read in again
  const gone = new Set(d.undo.ops.filter(o => !o.before).map(o => o.path.slice(6)));
  for (const x of Object.values(d.exchanges)) x.added = x.added.filter(i => !gone.has(i));
  d.undo = null;
  save(file, d);
  return { status: 200, restored: restore.length, kept };
}

module.exports = {
  parseMarks,
  writeMarks,
  changeSettings,
  status,
  addRound,
  changeRound,
  removeRound,
  exportBoard,
  importChanges,
  historyStep,
  undo,
  readTranscript
};

