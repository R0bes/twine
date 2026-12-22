'use strict';
/* Exchange with Twine Buddy (an external chat), and the recording rounds of a board.

   out: the whole board plus the transcripts that are not worked in yet ("twine-buddy-exchange")
   in:  only what Buddy added, changed or deleted ("twine-buddy-changes"), applied to the same board

   The exchange format is not the storage format: it is kept small for a language model. Entries go by their
   permanent numbers (K12 card, R3 reference, M7 meta object, A2 analysis; see meta-objects.js), which are the same
   in every exchange and on the board. Highlights stand in the card text as ⟨word⟩, so nobody has to count
   characters; the few that something points to are called H1, H2, … within one exchange.

   Everything here is kept in <board>.buddy.json, next to the board and out of reach of the websocket:
   { rounds, exchanges: { id: { hashes, loose, omitted, added, own, alias, inline } }, state, settings, undo, history,
     answers: what Buddy sent and nobody has decided on yet, and the last ones that are done; see buddy-answers.js } */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { cardTimes, free } = require('./times');
const { OPTIONS, TASKS, DEFAULTS, cleanSettings, fillPrompt } = require('./buddy-settings');
const { PREFIX, KINDS, PRIOS, STATUSES, HIDDEN, SECTIONS, label, flowOf, sectionsOf, upgradeItem } = require('./meta-objects');
const { resolveRefs, withSections, rangesOf, rangeName, readActions } = require('./buddy-refs');
const { planMerge, absorbed } = require('./merge');
const { statistics } = require('./statistics');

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
const fullHash = ({ acc, when, no, px, py, ...item }) => {
  // set and taken back again is the same as never set
  for (const k of ['hidden', 'status', 'sect']) if (!item[k]) delete item[k];
  return sha(stable(free(when) ? item : { ...item, when })).slice(0, 16);
};
// Whether something is hidden, talked about or moved within the agenda is no change of content either; it is compared
// on its own (looseOf), so that hiding a card never stands in the way of an analysis of its words.
const hashOf = ({ hidden, status, ...item }) => {
  if (item.type !== 'topic') return fullHash(item);
  const { ord, ...topic } = item;
  return fullHash(topic);
};
const looseOf = it => `${it?.hidden || ''}|${it?.status || ''}`;
const LOOSE = ['status', 'ord'];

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
    sect: v => v === '' || SECTIONS.includes(v),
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
    c: finite,
    weight: v => [1, 2, 3].includes(v),
    line: v => ['', 'plain', 'arrow', 'dashed'].includes(v)
  },
  meta: {
    kind: v => KINDS.includes(v),
    text: v => text(20000)(v) && !!v.trim(),
    refs: v => Array.isArray(v) && v.length <= 30 && v.every(id => typeof id === 'string' && ID.test(id)),
    tags: v => Array.isArray(v) && v.length <= 12 && v.every(t => typeof t === 'string' && t.trim() && t.length <= 40),
    prio: v => PRIOS.includes(v),
    weights: v => isObj(v) && Object.keys(v).length <= 30 && Object.entries(v).every(([id, w]) => ID.test(id) && [1, 2, 3].includes(w)),
    status: v => STATUSES.includes(v),
    group: v => typeof v === 'string' && ID.test(v)
  },
  topic: {
    title: v => text(300)(v) && !!v.trim(),
    note: text(4000),
    refs: v => Array.isArray(v) && v.length <= 100 && v.every(id => typeof id === 'string' && ID.test(id)),
    status: v => STATUSES.includes(v),
    ord: finite
  },
  hl: { ...COMMON, on: v => typeof v === 'string' && ID.test(v), s: finite, e: finite, quote: text(2000), c: finite }
};
const hasRefs = type => type === 'meta' || type === 'topic';
// what Buddy may change about something a person wrote
const FREE = { meta: ['status'], topic: ['status', 'ord'] };
// Changes to these fields create a new revision.
const VERSIONED = ['title', 'text', 'when', 'role', 'label', 'by', 'flags'];

// The initial prompt has exactly one source, buddy-prompt.md; the settings of the board are filled in.
// A connected chat gets a part of it (mcpGuide): no interface, no copying.
const PROMPT = fs.readFileSync(path.join(__dirname, 'buddy-prompt.md'), 'utf8').replace(/^<!--[\s\S]*?-->\s*/, '').trim();
const MCP_PARTS = ['Haltung', 'Regeln', 'Wiederholte Analysen', 'Karten', 'Verknüpfungen', 'Metaobjekte', 'Gesprächsthemen', 'Sichtbarkeit und Zusammenführen', 'Aktionen', 'Änderungen'];
const PARTS = new Map(PROMPT.split(/^(?=#{2,3} )/m).map(p => [/^#+ (?:\d+\. )?(.*)/.exec(p)?.[1], p.trim()]));
const mcpGuide = () => `# Twine über Werkzeuge

\`changes\` für preview_changes, submit_changes und apply_changes. Alles, was leer ist, weglassen; \`settings\` nur, wenn die Menschen eine Einstellung ändern wollen:

{"format":"twine-buddy-changes","version":3,"exchangeId":"<aus get_board_exchange>","boardId":"<board.id>","analysis":{"title":"<Name des Auftrags>"},"add":{"notes":[{"id":"n1","kind":"beobachtung","text":"…","refs":["K3-K5","K9"]}]},"update":{"cards":[]},"delete":[],"visibility":[],"merge":[],"actions":[{"do":"focus","refs":["n1"]}]}

Mit apply_changes gelten eigene Metaobjekte, Themen, Verknüpfungen und Markierungen sofort. Was Beiträge oder Einträge von Menschen ändert, bleibt als Vorschlag offen (\`needsPerson\`).

Bereiche wie "K3-K5" gelten in allen \`refs\`, nicht in \`src\` und \`dst\`.

${MCP_PARTS.map(n => PARTS.get(n)).join('\n\n')}`.replace(/^- (`integratedRounds`|Fordere für|Integriere keine).*\n/gm, '').replace(/\n+Der Copy-Button muss.*/g, '');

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
    const d = { rounds: [], exchanges: {}, state: {}, undo: null, history: {}, answers: [], ...JSON.parse(fs.readFileSync(file, 'utf8')) };
    // earlier imports can still be taken back after their notes became meta objects
    for (const entry of [d.undo, ...Object.values(d.history)])
      for (const o of entry?.ops || []) for (const side of ['before', 'after']) if (o[side]) o[side] = upgradeItem(o[side]);
    return d;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return { rounds: [], exchanges: {}, state: {}, undo: null, history: {}, answers: [] };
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
  return { status: 200, rounds: d.rounds.map(info), canUndo: !!d.undo, instructions: fillPrompt(PROMPT, settings), settings, options: OPTIONS, tasks: TASKS };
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

// items: everything on the board, all of it keeps its name; shown: what travels along
function compact(items, shown = items, context = new Set()) {
  const alias = {},
    short = new Map(),
    counts = {},
    name = (prefix, id) => {
      const a = prefix + (counts[prefix] = (counts[prefix] || 0) + 1);
      alias[a] = id;
      short.set(id, a);
      return a;
    };
  const every = type =>
      [...items].filter(([, v]) => v.type === type).sort(([, a], [, b]) => (a.ord ?? a.ts ?? 0) - (b.ord ?? b.ts ?? 0)),
    of = type => every(type).filter(([id]) => shown.has(id));
  for (const type of Object.keys(PREFIX)) {
    const all = every(type);
    counts[PREFIX[type]] = all.reduce((max, [, it]) => Math.max(max, it.no || 0), 0);
    for (const [id, it] of all) if (label(it)) (alias[label(it)] = id), short.set(id, label(it));
    for (const [id, it] of all) if (!label(it)) name(PREFIX[type], id);
  }
  // a highlight that something points to needs a name of its own; the others live in the card text
  const pointedAt = new Set(
      [...items.values()].flatMap(x => (x.type === 'ref' ? [x.src?.id, x.dst?.id] : hasRefs(x.type) ? x.refs || [] : []))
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
      section: c.role === 'abschnitt' && c.sect !== 'conversation' ? c.sect : undefined,
      flags: c.flags,
      when: c.when && (c.when.d || c.when.tm) ? [c.when.d, c.when.tm].filter(Boolean).join(' ') : undefined,
      hidden: c.hidden,
      includes: (c.merged || []).filter(m => m.no).map(m => PREFIX.card + m.no),
      context: context.has(id) || undefined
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
        weight: r.weight,
        line: r.line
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
        weights: n.weights && Object.keys(n.weights).length ? Object.fromEntries(Object.entries(n.weights).filter(([i]) => (n.refs || []).includes(i) && items.has(i)).map(([i, w]) => [ref(i), w])) : undefined,
        tags: n.tags,
        priority: n.prio,
        status: n.status === 'open' ? undefined : n.status,
        analysis: items.has(n.group) ? ref(n.group) : undefined
      })
    ),
    analyses: of('group').map(([id, g]) => ({ id: ref(id), title: g.title })),
    ...(of('topic').length ? { topics: of('topic').map(([id, t]) =>
      lean({ id: ref(id), from: t.origin === 'buddy' ? 'buddy' : t.by || 'a', title: t.title, note: t.note,
        refs: (t.refs || []).filter(i => items.has(i)).map(ref), status: t.status || 'open' })
    ) } : {})
  };
}

/* What an exchange contains. Without `refs` it is the whole conversation, except for what is hidden or sits in a
   section of a kind that is left out. With `refs` it is only what they name, a few cards around it and what hangs on
   them. Whatever stays out is listed in `omitted`: Buddy learns that it exists, never what it says. */
function choice(items, settings, { refs = null, context = 3, hidden = settings.hidden } = {}) {
  const flow = flowOf(items), within = sectionsOf(flow), at = new Map(flow.map(([id], i) => [id, i]));
  const out = new Map(); // card -> why it stays out
  for (const [id, it] of items) if (it.type === 'card') {
    const kind = items.get(within.get(id))?.sect;
    if (it.hidden && !hidden) out.set(id, 'hidden');
    else if (settings.leaveOut.includes(kind)) out.set(id, 'section');
  }
  const near = new Set(), named = new Set();
  if (refs) {
    const cards = new Set(), add = (id, depth = 0) => {
      const it = items.get(id);
      if (!it || depth > 6 || (named.has(id) && it.type !== 'card')) return;
      if (it.type === 'card') return void cards.add(id);
      named.add(id);
      if (it.type === 'hl') add(it.on, depth + 1);
      if (it.type === 'ref') [it.src?.id, it.dst?.id].forEach(x => add(x, depth + 1));
      if (hasRefs(it.type)) (it.refs || []).forEach(x => add(x, depth + 1));
      if (it.type === 'group') for (const [n, note] of items) if (note.group === id) add(n, depth + 1);
    };
    withSections(refs, items).forEach(id => add(id));
    const around = id => { if (!cards.has(id) && !out.has(id)) near.add(id); };
    for (const id of cards) if (at.has(id))
      for (let d = 1; d <= context; d++) for (const i of [at.get(id) - d, at.get(id) + d]) if (flow[i]) around(flow[i][0]);
    // a question without its answer says little
    for (const it of items.values()) if (it.type === 'ref' && it.kind === 'ans')
      for (const [x, y] of [[it.src?.id, it.dst?.id], [it.dst?.id, it.src?.id]]) if (cards.has(x) && items.get(y)?.type === 'card') around(y);
    for (const [id, it] of items) if (it.type === 'card') {
      if (cards.has(id)) out.delete(id); // named explicitly
      else if (!near.has(id) && !out.has(id)) out.set(id, 'outside');
    }
  }
  const shown = new Map([...items].filter(([id, it]) => (it.type === 'card' ? !out.has(id) : named.has(id))));
  // marks, links and notes follow their cards; they may hang on each other, hence more than one round
  for (let round = 0, grew = true; grew && round < 6; round++) {
    grew = false;
    for (const [id, it] of items) {
      if (shown.has(id) || it.type === 'card') continue;
      const here = x => shown.has(x) || (items.get(x)?.type === 'hl' && shown.has(items.get(x).on));
      const live = (it.refs || []).filter(x => items.has(x));
      const take = it.type === 'hl' ? shown.has(it.on)
        : it.type === 'ref' ? here(it.src?.id) && here(it.dst?.id)
        : it.type === 'group' ? !refs || [...items].some(([n, note]) => note.group === id && shown.has(n))
        : hasRefs(it.type) ? (live.length ? live.some(here) : !refs) : false;
      if (take) shown.set(id, it), (grew = true);
    }
  }
  return { shown, near, out };
}

// What stays out, as short as possible: ranges of cards in reading order, numbers of everything else.
function omittedOf(items, shown, out, name, rest) {
  const list = rangesOf([...out.keys()], items, id => `${out.get(id)}|${items.get(id).hidden || ''}`).map(r => {
    const [reason, hidden] = r.tag.split('|');
    return lean({ cards: rangeName(r.ids, name), count: r.ids.length, reason, hidden });
  });
  for (const [key, type] of [['links', 'ref'], ['notes', 'meta'], ['topics', 'topic']]) {
    const nos = [...items].filter(([id, it]) => it.type === type && !shown.has(id) && it.no).map(([, it]) => it.no).sort((a, b) => a - b);
    if (!nos.length) continue;
    const runs = [];
    for (const n of nos) if (runs.length && runs.at(-1)[1] === n - 1) runs.at(-1)[1] = n; else runs.push([n, n]);
    const p = PREFIX[type];
    list.push({ [key]: runs.slice(0, 200).map(([a, b]) => (a === b ? p + a : `${p}${a}-${p}${b}`)).join(', '), count: nos.length, reason: rest });
  }
  return list;
}

const asks = (settings, area, fn) => {
  const a = OPTIONS.areas.find(x => x.id === area), f = a.functions.find(x => x.id === fn);
  return settings.level >= f.level && settings[area].strength > 0 && settings[area].on.includes(fn);
};

/* options: refs (what it is about), task (one of TASKS or free text), context (cards on each side), hidden (send
   hidden cards too), origin (address of this Twine as the browser sees it, for links) */
function exportBoard(file, store, id, { refs = null, task = '', context, hidden, origin = '' } = {}) {
  const d = load(file),
    settings = settingsOf(d),
    { title = '', date = '' } = store.get('boards/' + id) || {},
    items = withoutDrafts(itemsOf(store));
  let wanted = null;
  if (Array.isArray(refs) && refs.length) {
    const byNo = new Map([...items].filter(([, it]) => label(it)).map(([iid, it]) => [label(it), iid])), old = absorbed(items);
    const noOf = new Map([...items.values()].flatMap(it => (it.merged || []).filter(m => m.no).map(m => ['K' + m.no, m.id])));
    const find = r => byNo.get(r.toUpperCase()) || (items.has(r) ? r : old.get(r) || old.get(noOf.get(r.toUpperCase())));
    const { ids, missing } = resolveRefs(refs, find, items);
    if (!ids.length) return { ...fail(400, 'no_target'), missing };
    wanted = ids;
  }
  const { shown, near, out } = choice(items, settings, {
    refs: wanted, context: Number.isInteger(context) ? Math.max(0, Math.min(20, context)) : 3, ...(typeof hidden === 'boolean' ? { hidden } : {}) });
  const { alias, inline, ...content } = compact(items, shown, near);
  const names = new Map(Object.entries(alias).map(([a, iid]) => [iid, a])), name = iid => names.get(iid) || iid;
  const exchangeId = 'x-' + rnd();
  d.exchanges[exchangeId] = {
    hashes: Object.fromEntries([...shown].map(([iid, it]) => [iid, hashOf(it)])),
    // everything that exists, also what stayed out: its visibility and status can still be proposed
    loose: Object.fromEntries([...items].filter(([, it]) => it.type === 'card' || hasRefs(it.type)).map(([iid, it]) => [iid, looseOf(it)])),
    omitted: Object.fromEntries([...items].filter(([iid]) => !shown.has(iid)).map(([iid]) => [iid, 1])),
    added: [],
    own: [],
    alias,
    inline: Object.fromEntries(Object.entries(inline).map(([card, m]) => [card, m.map(x => x.id)]))
  };
  for (const old of Object.keys(d.exchanges).slice(0, -MAX_EXCHANGES)) delete d.exchanges[old];
  if (!save(file, d)) return fail(413, 'too_large');
  const known = TASKS.find(t => t.id === task), omitted = omittedOf(items, shown, out, name, wanted ? 'outside' : 'with_cards');
  return {
    status: 200,
    format: 'twine-buddy-exchange',
    version: 3,
    exchangeId,
    exportedAt: new Date().toISOString(),
    instructions: fillPrompt(PROMPT, settings),
    settings,
    board: { id, title, date, ...(/^https?:\/\//.test(origin) ? { link: `${origin}/?b=${id}&c={ref}` } : {}) },
    scope: wanted ? { type: 'selection', refs: wanted.map(name), cards: content.cards.length } : { type: 'board', cards: content.cards.length },
    ...(known ? { task: { id: known.id, text: known.text } } : typeof task === 'string' && task.trim() ? { task: { text: task.trim().slice(0, 4000) } } : {}),
    people: Object.fromEntries(Object.entries(store.get('meta/people') || {}).map(([k, p]) => [k, { n: p.n, c: p.c }])),
    ...content,
    ...(omitted.length ? { omitted } : {}),
    ...(asks(settings, 'analysis', 'statistics') ? { statistics: statistics(file, store, { cards: content.cards.map(c => alias[c.id]) }) } : {}),
    // transcripts already worked in live on as cards; only the new ones travel, and never with a selection
    rounds: d.rounds.map(({ digest, words, addedAt, ...r }) => (r.status === 'new' && !wanted ? { ...r, words } : r)),
    buddy: { state: d.state }
  };
}

/* Compare numbered entries with what Buddy already read, without exporting any text or updating the baseline.
   An item that was omitted from the earlier exchange cannot be classified as changed: it was not read then. */
function changesSince(file, store, { exchangeId, limit = 100, offset = 0 }) {
  const d = load(file), ex = Object.hasOwn(d.exchanges, exchangeId) ? d.exchanges[exchangeId] : null;
  if (!ex) return fail(409, 'unknown_exchange');
  const items = withoutDrafts(itemsOf(store));
  const { shown } = choice(items, settingsOf(d));
  const before = new Map(Object.entries(ex.alias || {}).filter(([name]) => /^[KRMAT]\d+$/.test(name)).map(([name, id]) => [id, name]));
  const read = id => Object.hasOwn(ex.hashes || {}, id);
  const changes = [];
  for (const [id, it] of shown) {
    const name = label(it);
    if (!name) continue; // inline highlights have no permanent number
    const kind = !before.has(id) ? 'added' : !read(id) ? 'notReadBefore' :
      ex.hashes[id] !== hashOf(it) || (Object.hasOwn(ex.loose || {}, id) && ex.loose[id] !== looseOf(it)) ? 'changed' : '';
    if (kind) changes.push({ id: name, kind });
  }
  for (const [id, name] of before) {
    if (!read(id) || shown.has(id)) continue;
    // Do not reveal text or newly hidden changes; only report that a known entry is no longer in scope.
    changes.push({ id: name, kind: items.has(id) ? 'omitted' : 'removed' });
  }
  changes.sort((a, b) => a.id[0].localeCompare(b.id[0]) || Number(a.id.slice(1)) - Number(b.id.slice(1)));
  const counts = { added: 0, changed: 0, removed: 0, omitted: 0, notReadBefore: 0 };
  for (const change of changes) counts[change.kind]++;
  return { status: 200, exchangeId, total: changes.length, counts, changes: changes.slice(offset, offset + limit),
    ...(offset + limit < changes.length ? { nextOffset: offset + limit } : {}) };
}

/* Single entries as they are now. With an exchange they become part of it, so that changes may refer to them. */
function objects(file, store, { refs, exchangeId }) {
  const items = withoutDrafts(itemsOf(store)), byNo = new Map([...items].filter(([, it]) => label(it)).map(([id, it]) => [label(it), id]));
  const old = absorbed(items), noOf = new Map([...items.values()].flatMap(it => (it.merged || []).filter(m => m.no).map(m => ['K' + m.no, m.id])));
  const { ids, missing } = resolveRefs(refs, r => byNo.get(r.toUpperCase()) || old.get(noOf.get(r.toUpperCase())), items);
  if (!ids.length) return { ...fail(400, 'no_target'), missing };
  const wanted = withSections(ids, items), shown = new Map(wanted.map(id => [id, items.get(id)]));
  const { alias, inline, ...content } = compact(items, shown);
  if (exchangeId !== undefined) {
    const d = load(file), ex = Object.hasOwn(d.exchanges, exchangeId) ? d.exchanges[exchangeId] : null;
    if (!ex) return fail(409, 'unknown_exchange');
    for (const [id, it] of shown) {
      ex.hashes[id] = hashOf(it);
      ex.loose && (ex.loose[id] = looseOf(it));
      if (ex.omitted) delete ex.omitted[id];
      ex.alias[label(it)] = id;
      if (inline[id]) ex.inline[id] = inline[id].map(m => m.id);
    }
    if (!save(file, d)) return fail(413, 'too_large');
  }
  return { status: 200, ...Object.fromEntries(Object.entries(content).filter(([, v]) => v.length)), ...(missing.length ? { missing } : {}) };
}

/* Buddy's answer, turned into plain item changes: real ids, and highlight entries from the ⟨…⟩ in the texts.
   Returns null if the file is not shaped like an answer. */
function expand(exchange, current, changes) {
  const list = (part, key) => {
    const v = part == null ? [] : (part[key] ?? []);
    return Array.isArray(v) ? v : null;
  };
  const add = { card: list(changes.add, 'cards'), ref: list(changes.add, 'links'), meta: list(changes.add, 'notes'), topic: list(changes.add, 'topics') },
    update = { card: list(changes.update, 'cards'), ref: list(changes.update, 'links'), meta: list(changes.update, 'notes'), topic: list(changes.update, 'topics') },
    del = changes.delete ?? [];
  const all = [...Object.values(add), ...Object.values(update), del];
  if (!all.every(Array.isArray) || all.reduce((n, x) => n + x.length, 0) > MAX_CHANGES) return null;
  const seen = all.slice(0, -1).flat().map(x => x && x.id).concat(del);
  if (new Set(seen).size !== seen.length) return { duplicate: true };

  // K12 and k12 are the same
  const known = a => [a, String(a).toUpperCase()].filter(k => Object.hasOwn(exchange.alias, k)).map(k => exchange.alias[k])[0];
  // new ids are made from the export's id, so reading the same answer twice finds its own entries again
  const fresh = new Map(
    [...add.card, ...add.ref, ...add.meta, ...add.topic]
      .map(x => x && x.id)
      .filter(a => typeof a === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(a) && !known(a))
      .map(a => [a, `${changes.exchangeId}-${a}`])
  );
  // a card that was taken in by another one since then: whoever points to it means the new one
  const taken = absorbed(current),
    byNo = new Map([...current.values()].flatMap(it => (it.merged || []).filter(m => m.no).map(m => [PREFIX.card + m.no, m.id])));
  const own = a => known(a) || fresh.get(a) || a;
  const real = a => {
    const id = known(a) || fresh.get(a) || (typeof a === 'string' && byNo.get(a.toUpperCase())) || a;
    return current.has(id) ? id : taken.get(id) || id;
  };
  /* "K3-K7" and "K3, K7" mean the same here as everywhere else. A range covers what the conversation says between its
     ends: neither section headings nor hidden cards that Buddy was not shown. What cannot be resolved stays as it is
     and is then reported as a missing target. */
  const targetsOf = a => {
    if (typeof a !== 'string') return [''];
    const single = real(a);
    if (current.has(single) || fresh.has(a) || !/[-–—,;.\s]/.test(a.trim())) return [single];
    const { ids, missing } = resolveRefs(a, real, current);
    if (missing.length) return [a];
    const said = new Set(a.toUpperCase().match(/K?\d+/g).map(n => real(n.startsWith('K') ? n : 'K' + n)));
    return ids.filter(id => said.has(id) || !(['abschnitt', 'zeitpunkt'].includes(current.get(id).role) || (current.get(id).hidden && exchange.omitted?.[id])));
  };
  const out = { add: [], update: [], delete: del.map(own) },
    names = {},
    about = {},
    lost = [];
  for (const a of del) names[own(a)] = String(a);

  const convert = (type, raw) => {
    const x = { ...raw, id: own(raw.id), type };
    names[x.id] = raw.id;
    about[x.id] = raw.title || raw.text || raw.label;
    if (type === 'card' && 'section' in x) x.sect = x.section;
    if (type === 'topic' && 'order' in x) x.ord = x.order;
    if (hasRefs(type)) {
      if (Array.isArray(x.refs)) x.refs = [...new Set(x.refs.flatMap(targetsOf))];
      if (isObj(x.weights)) x.weights = Object.fromEntries(Object.entries(x.weights).map(([a, w]) => [real(a), w]));
      if ('priority' in x) x.prio = x.priority;
      if (typeof x.analysis === 'string') x.group = real(x.analysis);
    }
    if (type === 'ref') for (const k of ['src', 'dst']) if (typeof x[k] === 'string') x[k] = { id: real(x[k]) };
    // A link is drawn in the colour of whoever it starts from. Buddy is nobody in the conversation.
    if (type === 'ref' && !person(x.by)) {
      const from = add.card.find(c => isObj(c) && own(c.id) === x.src?.id) || current.get(x.src?.id);
      if (current.has(x.id)) delete x.by;
      else x.by = person(from?.by) ? from.by : 'a';
    }
    return x;
  };
  const newMark = (card, by, m) => ({ type: 'hl', id: `${card}-m${markKey(m)}`, on: card, by, ...m });

  for (const type of ['card', 'ref', 'meta', 'topic']) {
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
  return { items: out, names, about, lost, real, fresh };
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
  type === 'topic' ? !!it.title : type === 'meta' ? !!it.text : type === 'card' ? person(it.by) : type === 'ref' ? person(it.by) && it.src && it.dst : person(it.by) && it.on;
// which field is the reason that an entry cannot be taken
const badField = (type, src) => Object.keys(src).find(k => FIELDS[type]?.[k] && !FIELDS[type][k](src[k])) ||
  ({ topic: ['title'], meta: ['text'], card: ['by', 'ord'], ref: ['by', 'src', 'dst'], hl: ['by', 'on'] }[type] || []).find(k => src[k] === undefined) || '';
const targets = it => (hasRefs(it.type) ? it.refs || [] : it.type === 'ref' ? [it.src.id, it.dst.id] : it.type === 'hl' ? [it.on] : []);

/* What the changes file would do to the board as it is now. Nothing is written here.
   Entries that clash with what happened since the export are left out and listed. */
function plan(exchange, current, changes, boardId) {
  const next = new Map(current),
    skipped = [],
    conflicted = new Set(),
    added = [];
  let unchanged = 0;
  const skip = (id, reason, field, refs) => {
    skipped.push({ id: String(id).slice(0, 64), reason, ...(field ? { field } : {}), ...(refs?.length ? { refs: refs.slice(0, 10) } : {}) });
    conflicted.add(id);
  };
  const touched = id => !exchange.hashes[id] || hashOf(current.get(id)) !== exchange.hashes[id];
  const loose = id => !!exchange.loose && id in exchange.loose && exchange.loose[id] !== looseOf(current.get(id));
  const absent = id => !!exchange.omitted?.[id];
  const mergedInto = absorbed(current);
  const { add = [], update = [], delete: del = [] } = changes.items;

  for (const raw of update) {
    const id = raw && raw.id,
      old = current.get(id);
    if (!old || !FIELDS[old.type]) {
      skip(id, mergedInto.has(id) ? 'merged' : 'missing');
      continue;
    }
    const fields = pick(old.type, raw);
    if (hasRefs(old.type) && old.origin !== 'buddy' &&
        (!fields || Object.keys(fields).some(k => !FREE[old.type].includes(k) && stable(old[k]) !== stable(fields[k])))) {
      skip(id, 'human');
      continue;
    }
    if (!fields) {
      skip(id, 'invalid', badField(old.type, raw));
      continue;
    }
    if (old.type === 'card' && (typeof old.source?.recordingId === 'string' || (old.when?.src && old.when.src === old.when.d + ' ' + old.when.tm) || (old.live && finite(old.ts) && !old.when?.d && !old.when?.tm))) {
      for (const key of ['when', 'ts', 'ord', 'mode', 'endOrd']) delete fields[key];
    }
    const diff = Object.keys(fields).filter(k => stable(old[k]) !== stable(fields[k]));
    if (!diff.length || (diff[0] === 'status' && diff.length === 1 && !old.status && fields.status === 'open')) unchanged++;
    else if (absent(id) && !diff.every(k => LOOSE.includes(k))) skip(id, 'not_exported');
    else if (diff.some(k => !hasRefs(old.type) || !LOOSE.includes(k)) ? touched(id) : false) skip(id, 'changed');
    else if (diff.includes('status') && loose(id)) skip(id, 'changed');
    else {
      const it = { ...old, ...Object.fromEntries(diff.map(k => [k, fields[k]])), ai: true };
      if (old.type !== 'hl' && !hasRefs(old.type) && diff.some(k => VERSIONED.includes(k))) {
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
      skip(id, 'invalid', badField(type, raw));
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
        skip(id, reason, ...(reason === 'no_target' ? ['refs', (fields.refs || []).filter(t => !next.has(t) || next.get(t).draft)] : []));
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
    if (type === 'topic') {
      if ((fields.refs || []).some(t => !next.has(t) || next.get(t).draft)) { skip(id, 'no_target', 'refs', fields.refs.filter(t => !next.has(t) || next.get(t).draft)); continue; }
      const all = [...next.values()].filter(t => t.type === 'topic');
      if (all.some(t => t.title.trim() === fields.title.trim())) { unchanged++; continue; }
      next.set(id, { type, bid: boardId, origin: 'buddy', note: '', ord: Math.max(0, ...all.map(t => t.ord || 0)) + 1, ts: Date.now(),
        ...fields, refs: fields.refs || [], title: fields.title.trim() });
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
      skip(id, 'invalid', 'ord');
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
    else if (absent(id)) skip(id, 'not_exported');
    else if (touched(id)) skip(id, 'changed');
    else if (hasRefs(old.type) && old.origin !== 'buddy') skip(id, 'human');
    else if ([...current.values()].some(x => hasRefs(x.type) && x.origin !== 'buddy' && x.refs.includes(id))) skip(id, 'commented');
    else {
      next.delete(id);
      dropped.add(id);
    }
  }
  // whatever hangs on a deleted entry goes with it, unless somebody has agreed to it
  for (const [id, it] of next)
    if ((it.type === 'ref' || it.type === 'hl') && targets(it).some(t => dropped.has(t))) next.delete(id);
    else if (hasRefs(it.type) && targets(it).some(t => dropped.has(t))) next.set(id, { ...it, refs: it.refs.filter(t => !dropped.has(t)) });

  // new or changed links need both ends; highlights of a card that was left out would sit on the wrong text
  for (const [id, it] of next) {
    if (it === current.get(id) || !['ref', 'hl', 'meta', 'topic'].includes(it.type)) continue;
    // a note may well refer to a card of which only a proposed change was left out
    if (targets(it).some(t => !next.has(t) || (!hasRefs(it.type) && conflicted.has(t)))) {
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
    if (exchange.omitted?.[id]) return 'not_exported';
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

/* What people said or wrote themselves. Buddy may add to it, but changing it is always a question to them, also when
   it may write directly (`asks`). Origin is only about that, nobody owns an entry. */
const human = it => !!it && (it.type === 'card' || (hasRefs(it.type) || it.type === 'group' ? it.origin !== 'buddy' : it.ai !== true));

/* Every entry a person can decide on. Highlights are decided with their card, and whatever disappears along with a
   deleted entry is decided with that one; `needs` are new entries that this one points to. */
function entriesOf(p, current, names) {
  const owner = o => {
    const id = o.path.slice(6), it = o.after || o.before;
    if (it.type === 'hl') return it.on;
    if (p.dropped.has(id)) return id;
    const gone = (o.before && targets(o.before).find(t => p.dropped.has(t))) || '';
    return gone && (!o.after || hasRefs(it.type)) ? gone : id;
  };
  const isNew = new Set(p.ops.filter(o => !o.before).map(o => o.path.slice(6)));
  const entries = new Map();
  for (const o of p.ops) {
    const it = o.after || o.before;
    if (it.type === 'group') continue;
    const key = (o.owner = owner(o));
    if (!entries.has(key)) entries.set(key, { key, needs: new Set(), changes: [] });
    const e = entries.get(key), id = o.path.slice(6);
    if (human(o.before) || o.after?.type === 'card') e.asks = true;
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
      id: label(old) || names[e.key] || '', by: it.by, origin: it.origin, group: it.group, kind: it.kind || it.role || '',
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

/* Cards that Buddy wants out of view, or back in it. Each element of `visibility` is one decision, however many
   cards it covers. Reasons that judge what somebody said (`GUARDED`) are always a question to the people. */
const GUARDED = ['off_topic', 'other'];
function visibilityPlan(raw, exchange, current, resolve) {
  const entries = [], skipped = [];
  if (raw === undefined || raw === null) return { entries, skipped };
  if (!Array.isArray(raw)) return { entries, skipped: [{ id: 'visibility', reason: 'invalid', about: '' }] };
  for (const [i, v] of raw.slice(0, 200).entries()) {
    const key = 'visibility-' + (i + 1);
    const hidden = v?.hidden === true ? 'other' : v?.hidden === false ? '' : v?.hidden;
    if (!isObj(v) || (hidden !== '' && !HIDDEN.includes(hidden))) { skipped.push({ id: key, reason: 'invalid', about: '' }); continue; }
    const { ids, missing } = resolveRefs(v.refs ?? [], resolve, current);
    for (const m of missing) skipped.push({ id: m, reason: 'no_target', about: '' });
    const cards = withSections(ids, current).filter(id => current.get(id).type === 'card' && !current.get(id).draft);
    if (!ids.length && !missing.length) skipped.push({ id: key, reason: 'no_target', about: '' });
    const open = cards.filter(id => {
      const now = current.get(id).hidden || '';
      if (now === hidden) return false;
      // somebody decided about this card since, or it did not exist yet
      if (exchange.loose?.[id] === looseOf(current.get(id))) return true;
      skipped.push({ id, reason: 'changed', about: String(current.get(id).title || current.get(id).text || '').slice(0, 40) });
      return false;
    });
    if (open.length) entries.push({ key, type: 'visibility', action: hidden ? 'hide' : 'show', hidden, ids: open,
      unsure: v.unsure === true || GUARDED.includes(hidden), note: typeof v.note === 'string' ? v.note.trim().slice(0, 500) : '' });
  }
  return { entries, skipped };
}
const withHidden = ({ hidden: _, ...it }, hidden) => (hidden ? { ...it, hidden } : it);

function mergeRequests(raw, exchange, current, resolve) {
  const entries = [], skipped = [];
  if (raw === undefined || raw === null) return { entries, skipped };
  if (!Array.isArray(raw)) return { entries, skipped: [{ id: 'merge', reason: 'invalid', about: '' }] };
  for (const [i, m] of raw.slice(0, 200).entries()) {
    const key = 'merge-' + (i + 1), { ids, missing } = resolveRefs(Array.isArray(m) || typeof m === 'string' ? m : m?.refs ?? [], resolve, current);
    const about = ids.map(id => label(current.get(id))).join(', ');
    if (missing.length) skipped.push({ id: missing.join(', '), reason: 'no_target', about });
    // all of them are one card already
    else if (ids.length === 1) continue;
    else if (ids.some(id => exchange.omitted?.[id])) skipped.push({ id: about, reason: 'not_exported', about });
    else if (ids.some(id => !(exchange.own || []).includes(id) && exchange.hashes[id] !== hashOf(current.get(id)))) skipped.push({ id: about, reason: 'changed', about });
    else entries.push({ key, type: 'merge', action: 'merge', ids, unsure: m?.unsure === true });
  }
  return { entries, skipped };
}

/* The board after the chosen changes: first the plain ones, then visibility, then merges, so that a merge joins the
   corrected texts. Returns the operations that lead there. What a merge touches belongs together (`unit`): it can
   only be taken back as a whole. */
function compose(current, ops, visibility, merges) {
  const next = new Map(current), unit = new Map(), failed = [], done = new Map();
  for (const o of ops) o.after ? next.set(o.path.slice(6), o.after) : next.delete(o.path.slice(6));
  for (const v of visibility) for (const id of v.ids) if (next.has(id)) next.set(id, withHidden(next.get(id), v.hidden));
  for (const m of merges) {
    const old = absorbed(next), p = planMerge(next, m.ids.map(id => (next.has(id) ? id : old.get(id) || id)));
    if (p.problem) { failed.push({ key: m.key, id: m.ids.map(id => label(current.get(id))).join(', '), reason: p.problem }); continue; }
    done.set(m.key, p);
    const same = new Set([...p.changes.keys()].map(id => unit.get(id)).filter(Boolean));
    for (const [id, u] of unit) if (same.has(u)) unit.set(id, m.key);
    for (const [id, it] of p.changes) {
      it ? next.set(id, it) : next.delete(id);
      unit.set(id, m.key);
    }
  }
  const out = [], op = (id, before, after) => out.push({ path: 'items/' + id, before, after, ...(unit.has(id) ? { unit: unit.get(id) } : {}) });
  for (const [id, it] of next) if (it !== current.get(id)) op(id, current.get(id) || null, it);
  for (const [id, it] of current) if (!next.has(id)) op(id, it, null);
  return { ops: out, next, failed, done };
}

// writes the operations and remembers how to take them back
function record(d, ops, more = {}) {
  const historyId = rnd();
  d.history[historyId] = { ops, rounds: [], beforeState: d.state, afterState: d.state, added: [], applied: true, at: Date.now(), ...more };
  for (const key of Object.keys(d.history).slice(0, -MAX_HISTORY)) delete d.history[key];
  return historyId;
}

/* How open proposals look on the board, for browsers that show them in place: { id, keys } with `item` (new), `set`
   (changed fields), `del` (to be deleted) or `gone` (taken in by another card). `keys` are the entries it belongs to. */
const QUIET = ['v', 'hist', 'eb', 'ai', 'acc'];
function drawing(p, seen, final) {
  const owner = new Map(p.ops.map(o => [o.path.slice(6), o.owner]));
  return final.ops.map(({ path, before, after, unit }) => {
    const id = path.slice(6), it = after || before;
    const keys = it.type === 'group' ? p.ops.filter(o => o.after?.group === id).map(o => o.owner)
      : [owner.get(id), unit, ...seen.entries.filter(v => v.ids.includes(id)).map(v => v.key)];
    const out = { id, keys: [...new Set(keys.filter(Boolean))] };
    if (!before) { const { hist, ...item } = after; return { ...out, item }; }
    if (!after) return { ...out, [unit ? 'gone' : 'del']: true };
    const names = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => !QUIET.includes(k) && stable(before[k]) !== stable(after[k]));
    return { ...out, set: Object.fromEntries(names.map(k => [k, after[k] ?? ''])) };
  });
}

/* apply: write it, otherwise it is a preview. only: the keys of the entries that were accepted. While somebody goes
   through the proposals one by one, the rest of the answer (rounds, state) waits for the last decision: finish.
   decided: which keys of the answer are settled; the preview then also says how the board would look with the rest
   (`draw`). */
function importChanges(file, store, id, changes, apply, { only = null, finish = !only, from = '', decided = null } = {}) {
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
  const plain = entriesOf(p, current, x.names);

  const seen = visibilityPlan(changes.visibility, exchange, current, x.real), joins = mergeRequests(changes.merge, exchange, current, x.real);
  // what a merge would look like, with every correction of this answer
  const all = compose(current, p.ops, seen.entries, joins.entries);
  const failedKeys = new Set(all.failed.map(f => f.key));
  joins.entries = joins.entries.filter(m => !failedKeys.has(m.key));
  const isOpen = new Set(plain.filter(e => e.action === 'update').map(e => e.key));
  const special = [
    ...seen.entries.map(v => ({ ...v, asks: true, id: rangesOf(v.ids, current).map(r => rangeName(r.ids, i => label(current.get(i)))).join(', '), refs: v.ids.slice(0, 200), count: v.ids.length,
      about: v.note || v.ids.slice(0, 3).map(i => current.get(i).title || current.get(i).text || '').join(' · ').slice(0, 300), changes: [], needs: [], ids: undefined, note: undefined })),
    ...joins.entries.map(m => ({ key: m.key, type: 'merge', action: 'merge', asks: true, unsure: m.unsure, id: m.ids.map(i => label(current.get(i))).join(' + '), by: current.get(m.ids[0]).by,
      refs: m.ids, about: '', needs: [], takes: m.ids.filter(i => isOpen.has(i)),
      changes: [{ field: 'text', before: m.ids.map(i => current.get(i).text).join('\n¶ '), after: all.done.get(m.key).changes.get(all.done.get(m.key).into).text }] }))
  ];
  const entries = [...plain, ...special];
  const { actions, rejected: rejectedActions } = readActions(changes.actions, x.real, all.next);

  let wanted = Array.isArray(only) ? [...only] : null;
  if (decided) wanted = entries.map(e => e.key).filter(k => !decided(k));
  if (wanted) {
    for (const e of special) if (e.takes?.length && wanted.includes(e.key)) wanted.push(...e.takes);
    choose(p, plain, wanted);
    seen.entries = seen.entries.filter(v => wanted.includes(v.key));
    joins.entries = joins.entries.filter(m => wanted.includes(m.key));
  }
  if (!finish) nextState = d.state;
  const stateChanged = stable(nextState) !== stable(d.state);
  const summary = summaryOf(p.ops), final = compose(current, p.ops, seen.entries, joins.entries);
  if (seen.entries.length) summary.visibility = seen.entries.reduce((n, v) => n + v.ids.length, 0);
  if (final.done.size) summary.merge = final.done.size;
  const out = {
    status: 200,
    stateChanged,
    insights: p.ops.filter(o => !o.before && o.after?.type === 'meta').length,
    summary,
    ...(apply ? {} : { entries }),
    // named as Buddy named them, with a bit of text to recognise them by
    skipped: [...x.lost, ...p.skipped]
      .filter(s => Object.hasOwn(x.names, s.id) || current.get(s.id)?.type !== 'hl')
      .map(s => {
        const it = current.get(s.id) || {};
        return {
          id: x.names[s.id] || s.id,
          reason: s.reason,
          ...(s.field ? { field: { sect: 'section', prio: 'priority' }[s.field] || s.field } : {}),
          ...(s.refs ? { refs: s.refs } : {}),
          about: String(it.title || it.text || it.label || x.about[s.id] || '').slice(0, 40)
        };
      }).concat(legacy.skipped, addedInsights.skipped, seen.skipped.map(s => ({ ...s, id: label(current.get(s.id)) || s.id })), joins.skipped,
        all.failed.map(({ id, reason }) => ({ id, reason, about: 'Zusammenführen' }))),
    unchanged: p.unchanged,
    rounds: integrate.length,
    ...(actions.length || rejectedActions.length ? { actions, rejectedActions } : {})
  };
  if (!apply) return decided ? { ...out, draw: drawing(p, seen, final) } : out;
  out.keys = [...new Set([...p.ops.map(o => o.owner).filter(Boolean), ...seen.entries.map(v => v.key), ...final.done.keys()])];
  if (!final.ops.length && !integrate.length && !stateChanged) return out;

  // the way back is written down before anything changes
  const oldData = structuredClone(d), { ops } = final;
  const historyId = record(d, ops, { rounds: integrate, afterState: nextState, exchangeId: changes.exchangeId, added: p.added,
    ...(from ? { from } : {}), summary });
  d.undo = { ops, rounds: integrate, state: d.state, historyId };
  for (const r of d.rounds) if (integrate.includes(r.id)) r.status = 'integrated';
  d.state = nextState;
  exchange.added = [...new Set([...exchange.added, ...p.added])];
  // What this exchange changed itself is no conflict for the rest of the same answer.
  exchange.own = [...new Set([...(exchange.own || []), ...ops.filter(o => o.after?.type === 'card').map(o => o.path.slice(6))])];
  for (const o of ops) if (exchange.loose && o.after && o.path.slice(6) in exchange.loose) exchange.loose[o.path.slice(6)] = looseOf(o.after);
  if (!save(file, d)) return fail(413, 'too_large');
  try {
    store.batch(ops.map(o => [o.path, o.after]));
    if (stampCards(d, store)) save(file, d);
  } catch (e) {
    if (e.code !== 'quota' && e.code !== 'too_large') throw e;
    save(file, oldData);
    return fail(413, 'too_large');
  }
  // the numbers the new entries have from now on, by the name Buddy gave them
  const numbers = Object.fromEntries(p.added.map(i => [store.get('items/' + i)?.type === 'group' ? 'analysis' : x.names[i] || i, label(store.get('items/' + i))]).filter(([, no]) => no));
  return { ...out, historyId, numbers };
}

// Joins neighbouring cards by hand. The answer names the step, so that the browser can take it back.
function mergeCards(file, store, ids) {
  const current = itemsOf(store);
  if (!Array.isArray(ids) || !ids.every(i => typeof i === 'string')) return fail(400, 'invalid');
  const { ops, failed, done } = compose(current, [], [], [{ key: 'merge-1', ids }]);
  if (failed.length) return fail(409, failed[0].reason);
  const d = load(file), before = structuredClone(d), historyId = record(d, ops);
  if (!save(file, d)) return fail(413, 'too_large');
  try { store.batch(ops.map(o => [o.path, o.after])); }
  catch (e) {
    if (e.code !== 'quota' && e.code !== 'too_large') throw e;
    save(file, before);
    return fail(413, 'too_large');
  }
  return { status: 200, id: done.get('merge-1').into, historyId };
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
  // Do not overwrite another editor's changes.
  const free = op => {
    const now = current.get(op.path.slice(6)) || null;
    return op[expected] ? now && fullHash(now) === fullHash(op[expected]) : !now;
  };
  // a merge goes back as a whole or not at all, also when somebody has marked something in the joined card since
  const ours = new Set(entry.ops.map(o => o.path.slice(6))), stuck = new Set();
  for (const op of entry.ops) if (op.unit) {
    const id = op.path.slice(6), grown = reversing && op.after?.merged && [...current].some(([hid, h]) => h.type === 'hl' && h.on === id && !ours.has(hid));
    if (grown || !free(op)) stuck.add(op.unit);
  }
  for (const op of entry.ops) {
    if (stuck.has(op.unit) || !free(op)) continue;
    const now = current.get(op.path.slice(6)) || null;
    restore.push([op.path, op[dest]]);
    // as it is now, with the number and the place it got meanwhile, in case the step is taken again
    if (now) op[expected] = now;
    changed.push(op);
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
    if (exchange.loose) for (const op of changed) if (op[dest] && op.path.slice(6) in exchange.loose) exchange.loose[op.path.slice(6)] = looseOf(op[dest]);
    const ids = new Set(changed.filter(o => !o.before && entry.added.includes(o.path.slice(6))).map(o => o.path.slice(6)));
    exchange.added = reversing ? exchange.added.filter(i => !ids.has(i)) : [...new Set([...exchange.added, ...ids])];
  }
  // proposals of an answer that is still open are open again, or decided again
  for (const a of d.answers) if (!a.closed && a.steps?.[id]) for (const [k, no] of Object.entries(a.steps[id])) {
    if (reversing) delete a.applied[k];
    else a.applied[k] = no;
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
    if (o.after ? now && fullHash(now) === fullHash(o.after) : !now) restore.push([o.path, o.before]);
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

module.exports = { mcpGuide,
  parseMarks,
  writeMarks,
  changeSettings,
  status,
  addRound,
  changeRound,
  removeRound,
  exportBoard,
  changesSince,
  objects,
  importChanges,
  mergeCards,
  historyStep,
  load,
  save,
  itemsOf,
  withoutDrafts,
  settingsOf,
  compactItems: (items, shown) => compact(items, shown),
  hashOf,
  looseOf,
  stable,
  undo,
  readTranscript
};

