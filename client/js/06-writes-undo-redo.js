/* ================= writes, undo/redo ================= */
async function w(p) {
  try {
    await p;
  } catch (e) {
    const c = e && e.code;
    if (c === 'denied') toast('Keine Schreibrechte – ist der Einladungslink vollständig?', 6000, true);
    else if (c === 'too_large') toast('Eintrag zu groß zum Speichern.', 6000, true);
    else toast('Speichern fehlgeschlagen.', 4000, true);
  }
}
const ref = id => db.doc('items/' + id);
function rec(id) {
  redoStack = [];
  const b = items.get(id);
  const e = { id, before: b ? clone(b) : null };
  if (txBuf) txBuf.push(e);
  else {
    undoStack.push([e]);
    if (undoStack.length > 200) undoStack.shift();
  }
}
function begin() {
  txBuf = [];
}
function commit() {
  if (txBuf && txBuf.length) {
    undoStack.push(txBuf);
    if (undoStack.length > 200) undoStack.shift();
  }
  txBuf = null;
}
function put(id, d) {
  rec(id);
  items.set(id, d);
  return w(ref(id).set(d));
}
function patch(id, f) {
  rec(id);
  const o = items.get(id);
  if (o) {
    const n = { ...o };
    for (const k in f) n[k] = isObj(f[k]) && isObj(o[k]) ? { ...o[k], ...f[k] } : f[k];
    items.set(id, n);
  }
  return w(ref(id).update(f));
}
function del(id) {
  rec(id);
  items.delete(id);
  return w(ref(id).delete());
}
function swap(from, to) {
  const t = from.pop();
  if (!t) return false;
  to.push(t.map(e => ({ id: e.id, before: items.has(e.id) ? clone(items.get(e.id)) : null })));
  for (const e of t.slice().reverse()) {
    if (e.before) {
      items.set(e.id, e.before);
      w(ref(e.id).set(e.before));
    } else {
      items.delete(e.id);
      w(ref(e.id).delete());
    }
  }
  return true;
}
function doUndo() {
  if (!swap(undoStack, redoStack)) toast('Nichts rückgängig zu machen');
  editingId = null;
  render();
}
function doRedo() {
  if (!swap(redoStack, undoStack)) toast('Nichts wiederherzustellen');
  editingId = null;
  render();
}
function cascadeDelete(id) {
  const gone = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [k, v] of items) {
      if (gone.has(k)) continue;
      if (
        (v.on && gone.has(v.on)) ||
        (v.type === 'ref' && ((v.src && gone.has(v.src.id)) || (v.dst && gone.has(v.dst.id))))
      ) {
        gone.add(k);
        grew = true;
      }
    }
  }
  const undo = [...gone]
    .map(k => items.get(k))
    .filter(r => r && r.type === 'ref' && r.kind === 'ans')
    .map(r => r.dst && r.dst.id)
    .filter(t => t && !gone.has(t));
  begin();
  gone.forEach(k => {
    fresh.delete(k);
    del(k);
  });
  for (const t of undo) {
    const tg = items.get(t);
    if (tg && AUTOK.includes(tg.role) && !byType('ref').some(x => x.kind === 'ans' && x.dst && x.dst.id === t))
      patch(t, { role: '' });
  }
  commit();
  if (gone.has(sel)) sel = null;
}
