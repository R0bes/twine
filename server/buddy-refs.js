'use strict';
/* How the Buddy exchange names things: K12, "K3-K14" (every card between the two as they stand on the board, both
   included), "K3, K7". And the actions Buddy can ask for. Actions only ever show something that is already there; they
   carry no text, no address and no code, and none of them is stored. */
const { flowOf, sectionsOf, label } = require('./meta-objects');

const ACTIONS = ['focus', 'highlight', 'open', 'compare', 'clear', 'next', 'previous', 'reset', 'play', 'stop'];
const PLAIN = ['clear', 'next', 'previous', 'reset', 'stop']; // about what is shown already, without a target
const MAX_ACTIONS = 10;
const MAX_REFS = 200;

/* list: a reference or an array of them. resolve: 'K12' -> id or undefined. Returns { ids, missing }. */
function resolveRefs(list, resolve, items) {
  const ids = new Set(), missing = [];
  const raw = (Array.isArray(list) ? list : [list]).slice(0, MAX_REFS)
    .flatMap(r => (typeof r === 'string' ? r.slice(0, 2000)
      // Normalize a complete range before splitting a whitespace-separated list of references.
      .replace(/\b(K\d+)\s*(?:-|–|—|\.\.+|bis)\s*(K?\d+)\b/gi, '$1-$2')
      .split(/[,;]\s*|\s+(?=[KMRATH]\d)/i) : [r]));
  let flow = null;
  for (const r of raw) {
    const name = typeof r === 'string' ? r.trim() : '';
    if (!name) { if (typeof r !== 'string') missing.push(String(r).slice(0, 40)); continue; }
    const range = /^(K\d+)\s*(?:-|–|—|\.\.+|bis)\s*(K?\d+)$/i.exec(name);
    if (!range) {
      const id = resolve(name);
      if (id && items.has(id)) ids.add(id);
      else missing.push(name.slice(0, 40));
      continue;
    }
    flow ||= flowOf(items).map(([id]) => id);
    const from = flow.indexOf(resolve(range[1])), to = flow.indexOf(resolve(/^k/i.test(range[2]) ? range[2] : 'K' + range[2]));
    if (from < 0 || to < 0) missing.push(name.slice(0, 40));
    else for (const id of flow.slice(Math.min(from, to), Math.max(from, to) + 1)) ids.add(id);
  }
  return { ids: [...ids], missing };
}

// A section stands for all of its cards.
function withSections(ids, items) {
  if (!ids.some(id => items.get(id)?.role === 'abschnitt')) return ids;
  const within = sectionsOf(flowOf(items)), wanted = new Set(ids);
  return [...new Set([...ids, ...[...within].filter(([, sec]) => wanted.has(sec)).map(([id]) => id)])];
}

/* The cards of `ids` as ranges in reading order: [{ from, to, ids }]. `tag(id)` splits a range where it changes. */
function rangesOf(ids, items, tag = () => '') {
  const wanted = new Set(ids), out = [];
  let last = null;
  for (const [id] of flowOf(items)) {
    if (!wanted.has(id)) { last = null; continue; }
    const t = tag(id);
    if (last && last.tag === t) last.ids.push(id);
    else out.push((last = { tag: t, ids: [id] }));
  }
  return out;
}
const rangeName = (ids, name) => (ids.length > 1 ? `${name(ids[0])}-${name(ids.at(-1))}` : name(ids[0]));

function readActions(raw, resolve, items) {
  const actions = [], rejected = [];
  if (raw === undefined || raw === null) return { actions, rejected };
  if (!Array.isArray(raw)) return { actions, rejected: [{ do: '', reason: 'invalid' }] };
  for (const [i, a] of raw.entries()) {
    const what = a && typeof a === 'object' && typeof a.do === 'string' ? a.do : '';
    const no = (reason, more) => rejected.push({ do: what.slice(0, 20), reason, ...more });
    if (i >= MAX_ACTIONS) { no('too_many'); break; }
    if (!ACTIONS.includes(what)) { no('unknown_action'); continue; }
    if (PLAIN.includes(what)) { actions.push({ do: what, ids: [] }); continue; }
    const { ids, missing } = resolveRefs(a.refs ?? [], resolve, items);
    if (missing.length) no('no_target', { refs: missing });
    if (what === 'play' && (ids.length !== 1 || !items.get(ids[0]).source)) { no('no_audio'); continue; }
    if (what === 'compare' ? ids.length >= 2 : ids.length) actions.push({ do: what, ids: ids.slice(0, what === 'compare' ? 6 : MAX_REFS) });
    else if (!missing.length) no('no_target');
  }
  return { actions, rejected };
}

module.exports = { ACTIONS, resolveRefs, withSections, rangesOf, rangeName, readActions, label };
