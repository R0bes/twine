/* ================= derived ================= */
// while rendering, items do not change: the lookups that every card needs are done once
let lookups = null;
function byType(t) {
  let out = lookups && lookups.get(t);
  if (!out) {
    out = [...items].filter(([, v]) => v.type === t).map(([id, v]) => ({ id, ...v }));
    if (lookups) lookups.set(t, out);
  }
  return out;
}
const once = (key, fn) => {
  if (!lookups) return fn();
  if (!lookups.has(key)) lookups.set(key, fn());
  return lookups.get(key);
};
const hlsOf = id => {
  let by = lookups && lookups.get('hl by card');
  if (!by) {
    by = new Map();
    for (const h of byType('hl')) by.has(h.on) ? by.get(h.on).push(h) : by.set(h.on, [h]);
    if (lookups) lookups.set('hl by card', by);
  }
  return by.get(id) || [];
};
const flowItems = () =>
  [...items]
    .filter(([, v]) => v.type === 'card' && v.mode !== 'free')
    .map(([id, v]) => ({ id, ...v }))
    .sort((a, b) => num(a.ord) - num(b.ord));
const freeItems = () => [];
const isEmpty = it => !it || (it.type === 'card' && !it.title && !(it.text || '').trim() && !hasWhen(it));
function resolveHl(h, text) {
  const q = h.quote || '';
  if (!q) return null;
  const s = num(h.s),
    e = num(h.e);
  if (text.slice(s, e) === q) return [s, e];
  let best = -1,
    i = text.indexOf(q);
  while (i > -1) {
    if (best < 0 || Math.abs(i - s) < Math.abs(best - s)) best = i;
    i = text.indexOf(q, i + 1);
  }
  return best < 0 ? null : [best, best + q.length];
}
function excerpt(id) {
  const it = items.get(id);
  if (!it) return '(gelöscht)';
  if (it.type === 'hl') return '„' + (it.quote || '').slice(0, 40) + '“';
  if (it.type === 'group') return it.title || 'Analyse';
  if (it.type === 'topic') return it.title || 'Thema';
  if (it.type === 'meta') {
    const t = (it.text || '').replace(/\s+/g, ' ');
    return (t.length > 40 ? t.slice(0, 40) + '…' : t);
  }
  if (it.type === 'ref')
    return (
      it.label ||
      (it.kind === 'ans'
        ? 'Antwort-Verknüpfung'
        : 'Referenz: ' + excerpt(it.src && it.src.id) + ' → ' + excerpt(it.dst && it.dst.id))
    );
  const t = [it.title, it.text].filter(Boolean).join(' – ').replace(/\s+/g, ' ');
  return t.length > 50 ? t.slice(0, 50) + '…' : t || ROLES[it.role || ''] || 'Karte';
}
let focusF = new Set(),
  locks = new Map();
const cmtRefs = () =>
  byType('ref').some(
    r => items.get(r.src?.id)?.type === 'meta' || items.get(r.dst?.id)?.type === 'meta'
  );
/* What a section holds; a section without a kind is ordinary conversation (see server/meta-objects.js). */
const SECTS = {
  conversation: ['Gespräch', 'l:messages-square'],
  meta_conversation: ['Metagespräch', 'l:message-circle-question'],
  transcription_review: ['Transkriptionsreview', 'l:spell-check'],
  technical: ['Technische Unterbrechung', 'l:settings-2'],
  pause: ['Pause', 'l:pause'],
  other: ['Sonstiges', 'l:ellipsis']
};
const sectOf = it => (SECTS[it?.sect] ? it.sect : 'conversation');
// card id -> id of its section card; a section belongs to itself
const sectionMap = () => once('sections', () => {
  const out = new Map();
  let open = null;
  for (const it of flowItems()) {
    if (it.draft) continue;
    if (it.role === 'abschnitt') open = it;
    else if (open && num(it.ord) > num(open.endOrd ?? open.ord)) open = null;
    if (open) out.set(it.id, open.id);
  }
  return out;
});
const sectionIdOf = id => { const s = sectionMap().get(id); return s && !items.get(s).transcription ? s : ''; };
const sectionCards = id => [...sectionMap()].filter(([, s]) => s === id).map(([c]) => c);
// what people said: no sections, points in time, proposals or technical helpers
const isTalk = it => it.type === 'card' && !it.draft && !it.transcription && !['abschnitt', 'zeitpunkt'].includes(it.role);
function cardCount() {
  const all = byType('card').filter(isTalk), hidden = all.filter(it => it.hidden), seen = all.filter(it => !it.hidden && !filtDim(it));
  return { total: all.length, visible: seen.length, hidden };
}
const FILTERS = () => ({
  draft: 'Transkriptvorschläge',
  fragen: 'Offene Fragen und Bitten',
  regeln: 'Vereinbarungen',
  ...Object.fromEntries(Object.entries(FLAGS).map(([k, [name]]) => [k, name])),
  a: pname('a'),
  b: pname('b'),
  ...Object.fromEntries(Object.entries(SECTS).map(([k, [name]]) => ['s:' + k, name]))
});
const FGROUP = { draft: 's', fragen: 's', regeln: 's', ...Object.fromEntries(Object.keys(FLAGS).map(k => [k, 's'])), a: 'p', b: 'p', ...Object.fromEntries(Object.keys(SECTS).map(k => ['s:' + k, 'k'])) };
function matchF(it) {
  const groups = {};
  focusF.forEach(k => {
    (groups[FGROUP[k]] = groups[FGROUP[k]] || []).push(k);
  });
  return Object.values(groups).every(ks => ks.some(k => match1(it, k)));
}
function match1(it, k) {
  if (FLAGS[k]) return it.type === 'card' && flagsOf(it).includes(k);
  if (k.startsWith('s:')) return sectOf(items.get(sectionMap().get(it.id))) === k.slice(2);
  switch (k) {
    case 'draft':
      return !!it.draft;
    case 'fragen':
      return OPENERS.includes(it.role) && qState(it.id) === 'open';
    case 'regeln':
      return it.role === 'regel';
    case 'a':
    case 'b':
      return ab(it.by) === k;
  }
  return true;
}
// Set by 29-scene.js: what is shown for the moment goes before the filters of this device, without changing them.
let sceneDims = () => null, sceneShows = () => false, sceneHides = () => false, sceneEntries = () => null, sceneRoom = () => 0;
const filtDim = it => sceneDims(it.id) ?? (focusF.size > 0 && !matchF(it));
const lockedBy = id => locks.get(id);

