'use strict';
/* A scene: what Buddy wants to show in answer to a question. It is a recipe over what is on the board, with a few
   things laid over it for the moment (notes, marked words, lines). Nothing of it is stored. One or more stations, which
   people and Buddy step through in the same way (client/js/29-scene.js).

   It is checked as a whole: either everything in it can be shown, or nothing is and `problems` says why. */
const { resolveRefs, withSections } = require('./buddy-refs');
const { KINDS } = require('./meta-objects');

const OTHERS = ['hide', 'dim', 'show'];
const LINES = ['plain', 'arrow', 'dashed'];
const LOCAL = /^[a-z][a-z0-9_-]{0,20}$/i;
const NUMBER = /^[KRMATH]\d+$/; // names of a station are looked up first, so "m1" is no M1

/* Where a quote stands in a text: { s, e } in UTF-16 units, or why not. Several places need `nth`, there is no guessing. */
function findQuote(text, quote, nth) {
  const at = [];
  for (let i = quote ? text.indexOf(quote) : -1; i >= 0; i = text.indexOf(quote, i + 1)) at.push(i);
  if (!at.length) return { reason: 'quote_not_found' };
  if (at.length > 1 && !nth) return { reason: 'quote_ambiguous', found: at.length };
  const s = at[(nth || 1) - 1];
  return s === undefined ? { reason: 'quote_not_found', found: at.length } : { s, e: s + quote.length };
}

function readScene(raw, resolve, items) {
  const problems = [];
  const stations = raw.stations.map((st, i) => {
    const no = (field, reason, more) => problems.push({ station: i + 1, field, reason, ...more });
    const names = new Map(), own = (list, letter) => (list || []).map((x, k) => {
      const name = x.id || letter + (k + 1);
      if (!LOCAL.test(name) || NUMBER.test(name) || names.has(name)) no(name, 'bad_id');
      names.set(name, `scene-${i}-${name}`);
      return { ...x, id: names.get(name) };
    });
    const marks = own(st.marks, 'm'), notes = own(st.notes, 'n'), links = own(st.links, 'l');
    const named = (list, field) => {
      const { ids, missing } = resolveRefs((list || []).filter(r => !names.has(r)), resolve, items);
      if (missing.length) no(field, 'no_target', { refs: missing.slice(0, 10) });
      return [...(list || []).filter(r => names.has(r)).map(r => names.get(r)), ...ids];
    };
    const one = (r, field) => { const ids = named([r], field); if (ids.length > 1) no(field, 'one_target'); return ids[0]; };
    const show = new Set(withSections(named(st.refs, 'refs'), items));
    const out = {
      title: st.title || '', text: st.text || '', others: st.others || 'hide',
      marks: marks.map(m => {
        const on = one(m.ref, 'marks');
        if (!on) return null;
        if (items.get(on)?.type !== 'card') return no('marks', 'not_a_card');
        const at = findQuote(String(items.get(on).text || ''), m.quote, m.nth);
        if (at.reason) return no('marks', at.reason, { refs: [m.ref], quote: m.quote.slice(0, 40), ...(at.found ? { found: at.found } : {}) });
        show.add(on);
        return { id: m.id, on, quote: m.quote, ...at, c: m.color || 0 };
      }).filter(Boolean),
      notes: notes.map(n => ({ id: n.id, kind: n.kind || 'beobachtung', text: n.text, refs: named(n.refs, 'notes') })),
      links: links.map(l => ({ id: l.id, src: one(l.src, 'links'), dst: one(l.dst, 'links'), weight: l.weight || 2, line: l.line || 'plain', label: l.label || '' }))
    };
    for (const n of out.notes) n.refs.forEach(r => show.add(r));
    for (const l of out.links) { show.add(l.src); show.add(l.dst); }
    // nothing points to something that is not there: what an entry is about comes along
    const reach = (id, depth = 0) => {
      const it = items.get(id);
      if (!it || depth > 4) return;
      const more = it.type === 'ref' ? [it.src?.id, it.dst?.id] : it.type === 'hl' ? [it.on] : it.type === 'group' ? [...items].filter(([, n]) => n.type === 'meta' && n.group === id).map(([n]) => n) : it.type === 'card' ? [] : it.refs || [];
      for (const x of more) if (items.has(x) && !show.has(x)) { show.add(x); reach(x, depth + 1); }
    };
    [...show].forEach(id => reach(id));
    out.show = [...show].filter(id => items.has(id));
    if (!out.show.length && !out.notes.length) no('refs', 'empty');
    return out;
  });
  return problems.length ? { problems } : { scene: { title: raw.title || '', stations } };
}

const str = (description, maxLength) => ({ type: 'string', description, maxLength });
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const list = (items, maxItems, description) => ({ type: 'array', items, maxItems, ...(description ? { description } : {}) });
const name = str('Eigener kurzer Name, damit andere Teile derselben Station darauf zeigen können, etwa "n1".', 21);
const refs = list({ type: 'string' }, 60, 'Nummern oder Bereiche wie "K3-K5", oder eigene Namen dieser Station.');
const SCHEMA = {
  title: str('Kurze Überschrift der Antwort.', 120),
  stations: { ...list(obj({
    title: str('Überschrift der Station.', 120), text: str('Ein bis drei Sätze dazu.', 600), refs,
    others: { type: 'string', enum: OTHERS, description: 'Was mit den übrigen Karten geschieht, nur in der Ansicht. Vorgabe hide.' },
    marks: list(obj({ id: name, ref: str('Karte', 12), quote: str('Wörtliche Textstelle der Karte.', 2000), nth: { type: 'integer', minimum: 1, maximum: 99, description: 'Die wievielte, wenn die Stelle mehrfach vorkommt.' }, color: { type: 'integer', minimum: 0, maximum: 5 } }, ['ref', 'quote']), 20, 'Hervorgehobene Textstellen.'),
    notes: list(obj({ id: name, kind: { type: 'string', enum: KINDS }, text: str('Deine Aussage, zum Beispiel eine andere Formulierung.', 2000), refs }, ['text', 'refs']), 8, 'Notizen neben den Karten, auf die sie sich beziehen.'),
    links: list(obj({ id: name, src: str('Von', 21), dst: str('Zu', 21), weight: { type: 'integer', minimum: 1, maximum: 3, description: 'Wie wichtig die Beziehung hier ist, nicht wie sicher. Vorgabe 2.' }, line: { type: 'string', enum: LINES, description: 'plain: Zusammenhang, arrow: Richtung, dashed: vermutet.' }, label: str('Kurze Beschriftung', 40) }, ['src', 'dst']), 20)
  }), 12, 'Eine Station oder mehrere, durch die alle blättern können.'), minItems: 1 }
};

module.exports = { readScene, findQuote, SCHEMA, LINES };
