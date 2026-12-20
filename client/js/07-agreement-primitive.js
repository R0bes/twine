/* ================= card revisions ================= */
const histOk = it => Array.isArray(it.hist) ? it.hist : [];
const answersOf = id =>
  byType('ref').filter(r => r.kind === 'ans' && r.src?.id === id && items.has(r.dst?.id));
const qState = id => answersOf(id).length ? 'ans' : 'open';
function bump(id, f) {
  const it = items.get(id);
  if (!it) return;
  // New cards and proposals have no history yet: there is no earlier revision to save.
  if (fresh.has(id) || it.draft) {
    patch(id, it.draft && it.source ? { ...f, source: { ...f.source, manual: true } } : f);
    return;
  }
  const nv = (it.v || 1) + 1;
  const h = {
    title: it.title || '',
    text: it.text || '',
    when: clone(it.when || {}),
    role: it.role || '',
    flags: [...flagsOf(it)],
    label: it.label || '',
    dur: it.dur ?? null,
    v: it.v || 1,
    by: ab(it.by),
    ts: Date.now()
  };
  patch(id, {
    ...f,
    v: nv,
    hist: [...(Array.isArray(it.hist) ? it.hist : []), h].slice(-40)
  });
}
function partyTip(kind) {
  return kind === 'ah'
    ? '<span>Ziehen: Antwort wählen</span><span>Klick: Antwort anlegen</span>'
    : '<span>Ziehen: Referenz wählen</span><span>Klick: Referenz anlegen</span>';
}

