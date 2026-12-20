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
const canDelete = it => !!me && (it.role === 'zeitpunkt' || it.role === 'abschnitt' || ab(it.by) === me);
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
  if (it.type === 'cmt') {
    const t = (it.text || '').replace(/\s+/g, ' ');
    return '💬 ' + (t.length > 40 ? t.slice(0, 40) + '…' : t);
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
    r => (items.get(r.src && r.src.id) || {}).type === 'cmt' || (items.get(r.dst && r.dst.id) || {}).type === 'cmt'
  );
const FILTERS = () => ({
  todo: 'Von mir zu bestätigen',
  open: 'Zustimmung offen',
  fragen: 'Offene Fragen und Bitten',
  regeln: 'Vereinbarungen',
  merken: 'Gemerkt',
  a: pname('a'),
  b: pname('b')
});
const FGROUP = { todo: 's', open: 's', fragen: 's', regeln: 's', merken: 's', a: 'p', b: 'p' };
function matchF(it) {
  const groups = {};
  focusF.forEach(k => {
    (groups[FGROUP[k]] = groups[FGROUP[k]] || []).push(k);
  });
  return Object.values(groups).every(ks => ks.some(k => match1(it, k)));
}
function match1(it, k) {
  switch (k) {
    case 'todo':
      return AGREEABLE.includes(it.type) && !it.draft && !!me && !shared && (isObj(it.del) ? ab(it.del.by) !== me : !accepted(it, me));
    case 'open':
      return AGREEABLE.includes(it.type) && !it.draft && agState(it) !== 'ok';
    case 'fragen':
      return OPENERS.includes(it.role) && qState(it.id) !== 'ok';
    case 'regeln':
      return it.role === 'regel';
    case 'merken':
      return it.type === 'card' && flagsOf(it).includes('merken');
    case 'a':
    case 'b':
      return ab(it.by) === k;
  }
  return true;
}
const filtDim = it => focusF.size > 0 && !matchF(it);
const lockedBy = id => {
  const p = locks.get(id);
  return p && p !== actor() ? p : '';
};
const agreeables = () => [...items].filter(([, v]) => AGREEABLE.includes(v.type) && !v.draft).map(([id, v]) => ({ id, ...v }));
const myTodo = () => (me && !shared ? agreeables().filter(x => (isObj(x.del) ? ab(x.del.by) !== me : !accepted(x, me))) : []);
