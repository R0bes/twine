'use strict';
/* Joining neighbouring cards of one person into one, without losing anything. People and Buddy use the same rules.

   The first card takes in the others. Texts stand one after the other, marks move along with their words, and
   references, notes and topics that pointed to a taken-in card point to the new one. The audio of every part stays
   reachable: words that follow each other widen the range of the source, anything else is kept in `source.more`.
   The numbers of the taken-in cards are never given out again; `merged` remembers whom they belonged to. */
const { flowOf, sectionsOf, label } = require('./meta-objects');

const MAX_TEXT = 20000;
const MAX_CARDS = 30;
const LIST = /^\s*(?:[-*•◦▪☐☑]|\d+[.)])\s/m;
const segments = source => (source ? [{ recordingId: source.recordingId, wordStart: source.wordStart, wordEnd: source.wordEnd }, ...(source.more || [])] : []);

// All parts of the audio behind the cards, in order; ranges that follow each other become one.
function joinSources(cards) {
  const out = [];
  for (const part of cards.flatMap(c => segments(c.source))) {
    const last = out.at(-1);
    if (last && last.recordingId === part.recordingId && part.wordStart === last.wordEnd + 1) last.wordEnd = part.wordEnd;
    else out.push({ ...part });
  }
  if (!out.length) return undefined;
  const [first, ...more] = out;
  const { more: _, ...base } = cards.find(c => c.source).source;
  // the text no longer is what one cut of the recording says, so automatic corrections stay away from it
  return { ...base, ...first, manual: true, ...(more.length ? { more } : {}) };
}

/* items: Map of the board's items. Returns { problem } or { into, gone, changes: Map(id -> item or null) }.
   Nothing is written here. */
function planMerge(items, ids, now = Date.now()) {
  const list = [...new Set(ids)];
  if (list.length < 2 || list.length > MAX_CARDS) return { problem: 'invalid' };
  const flow = flowOf(items), at = new Map(flow.map(([id], i) => [id, i]));
  if (!list.every(id => at.has(id))) return { problem: 'missing' };
  list.sort((a, b) => at.get(a) - at.get(b));
  const cards = list.map(id => items.get(id)), [into, ...gone] = list;
  if (cards.some(c => ['abschnitt', 'zeitpunkt'].includes(c.role))) return { problem: 'not_joinable' };
  if (list.some((id, i) => i && at.get(id) !== at.get(list[i - 1]) + 1)) return { problem: 'not_neighbours' };
  if (cards.some(c => c.by !== cards[0].by)) return { problem: 'other_speaker' };
  const sections = sectionsOf(flow);
  if (list.some(id => sections.get(id) !== sections.get(into))) return { problem: 'other_section' };
  if (cards.some(c => (c.hidden || '') !== (cards[0].hidden || ''))) return { problem: 'other_visibility' };
  const roles = new Set(cards.map(c => c.role || '').filter(Boolean));
  if (roles.size > 1) return { problem: 'other_role' };

  const taken = new Set(list), changes = new Map();
  // a labelled reference between two of the cards would have to point from the card to itself
  for (const [id, r] of items) {
    if (r.type !== 'ref') continue;
    const owner = end => { const it = items.get(end?.id); return it?.type === 'hl' ? it.on : end?.id; };
    if (taken.has(r.src?.id) && taken.has(r.dst?.id)) {
      if (r.label || [...items.values()].some(n => (n.refs || []).includes(id) || n.src?.id === id || n.dst?.id === id)) return { problem: 'linked_together' };
      changes.set(id, null);
    } else if (r.label && taken.has(owner(r.src)) && taken.has(owner(r.dst)) && owner(r.src) !== owner(r.dst)) return { problem: 'linked_together' };
  }

  let text = '';
  const shift = new Map();
  for (const [i, c] of cards.entries()) {
    const own = String(c.text || '');
    const gap = !text || !own ? '' : [cards[i - 1].text, own].some(t => /\n/.test(t || '') || LIST.test(t || '')) ? '\n' : ' ';
    shift.set(list[i], text.length + gap.length);
    text += gap + own;
  }
  if (text.length > MAX_TEXT) return { problem: 'too_long' };

  for (const [id, it] of items) {
    if (it.type === 'hl' && taken.has(it.on)) {
      const by = shift.get(it.on);
      if (it.on !== into || by) changes.set(id, { ...it, on: into, s: it.s + by, e: it.e + by });
    } else if (it.type === 'ref' && !changes.has(id)) {
      const end = e => (gone.includes(e?.id) ? { ...e, id: into } : e);
      if (gone.includes(it.src?.id) || gone.includes(it.dst?.id)) changes.set(id, { ...it, src: end(it.src), dst: end(it.dst) });
    } else if (Array.isArray(it.refs) && it.refs.some(r => gone.includes(r)))
      changes.set(id, { ...it, refs: [...new Set(it.refs.map(r => (gone.includes(r) ? into : r)))] });
  }
  const first = cards[0], source = joinSources(cards);
  const next = {
    ...first,
    text,
    title: [...new Set(cards.map(c => (c.title || '').trim()).filter(Boolean))].join(' / ').slice(0, 300),
    role: [...roles][0] || '',
    flags: [...new Set(cards.flatMap(c => (Array.isArray(c.flags) ? c.flags : [])))],
    ...(source ? { source } : {}),
    merged: [...(first.merged || []), ...cards.slice(1).flatMap((c, i) => [
      { id: gone[i], ...(c.no ? { no: c.no } : {}), ...(c.ts ? { ts: c.ts } : {}), ...(c.when ? { when: c.when } : {}), at: shift.get(gone[i]) },
      ...(c.merged || []).map(m => ({ ...m, at: (m.at || 0) + shift.get(gone[i]) }))
    ])],
    v: (first.v || 1) + 1,
    hist: [...(Array.isArray(first.hist) ? first.hist : []), {
      title: first.title || '', text: first.text || '', when: first.when || {}, role: first.role || '',
      flags: Array.isArray(first.flags) ? first.flags : [], label: '', dur: first.dur ?? null, v: first.v || 1, by: first.eb || first.by, ts: now
    }].slice(-40)
  };
  // formatting is kept apart from the marks, if there is any
  if (cards.some(c => Array.isArray(c.fmt) && c.fmt.length))
    next.fmt = cards.flatMap((c, i) => (c.fmt || []).map(f => ({ ...f, s: f.s + shift.get(list[i]), e: f.e + shift.get(list[i]) })));
  changes.set(into, next);
  for (const id of gone) changes.set(id, null);
  // a section reaches up to its last card
  for (const [id, it] of items)
    if (it.type === 'card' && it.role === 'abschnitt' && Number.isFinite(it.endOrd) && gone.some(g => items.get(g).ord === it.endOrd))
      changes.set(id, { ...it, endOrd: first.ord });
  return { into, gone, changes, about: `${list.map(id => label(items.get(id))).join(', ')}` };
}

// Where a card went that no longer exists on its own: old id -> id of the card that took it in.
function absorbed(items) {
  const out = new Map();
  for (const [id, it] of items) for (const m of it.merged || []) if (!items.has(m.id)) out.set(m.id, id);
  return out;
}

module.exports = { planMerge, joinSources, segments, absorbed };
