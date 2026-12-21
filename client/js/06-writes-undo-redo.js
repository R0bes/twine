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
/* Every write is answered by a snapshot of its own. One action may write several cards, so the first snapshot still
   has the old state of the others: while a card has unanswered writes, what is shown here counts. */
const unanswered = new Map(); // card id -> number of writes under way
const held = new Set(); // cards whose snapshot was set aside meanwhile
let stored = new Map(); // what the server has, as of the last snapshot
function applySnapshot(m) {
  stored = m;
  const next = new Map(m);
  for (const id of unanswered.keys()) {
    held.add(id);
    if (items.has(id)) next.set(id, items.get(id));
    else next.delete(id);
  }
  for (const id of fresh) if (!next.has(id) && items.has(id)) next.set(id, items.get(id));
  items = next;
}
function answered(id) {
  const left = unanswered.get(id) - 1;
  if (left > 0) return void unanswered.set(id, left);
  unanswered.delete(id);
  if (!held.delete(id)) return;
  if (stored.has(id)) items.set(id, stored.get(id));
  else if (!fresh.has(id)) items.delete(id);
  safeRender();
}
function write(id, promise) {
  unanswered.set(id, (unanswered.get(id) || 0) + 1);
  return w(promise.finally(() => answered(id)));
}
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
  return write(id, ref(id).set(d));
}
function patch(id, f) {
  rec(id);
  const o = items.get(id);
  if (o) {
    const n = { ...o };
    for (const k in f) n[k] = isObj(f[k]) && isObj(o[k]) ? { ...o[k], ...f[k] } : f[k];
    items.set(id, n);
  }
  return write(id, ref(id).update(f));
}
function del(id) {
  rec(id);
  items.delete(id);
  return write(id, ref(id).delete());
}
function swap(from, to) {
  const t = from.pop();
  if (!t) return false;
  to.push(t.map(e => ({ id: e.id, before: items.has(e.id) ? clone(items.get(e.id)) : null })));
  for (const e of t.slice().reverse()) {
    if (e.before) {
      items.set(e.id, e.before);
      write(e.id, ref(e.id).set(e.before));
    } else {
      items.delete(e.id);
      write(e.id, ref(e.id).delete());
    }
  }
  return true;
}
let buddyHistoryBusy = false;
function recordBuddyHistory(id) {
  redoStack = [];
  undoStack.push({ buddyHistory: id });
  if (undoStack.length > 200) undoStack.shift();
  renderTools();
}
async function stepBuddyHistory(from, to, action) {
  if (buddyHistoryBusy) return;
  const entry = from.at(-1), board = cur;
  buddyHistoryBusy = true;
  from.pop();
  try {
    const result = await api('POST', 'boards/' + board + '/buddy/history', { id: entry.buddyHistory, action });
    if (cur !== board) return;
    if (action === 'redo' || redoStack === to) to.push(entry);
    if (result.kept) toast(result.kept + ' inzwischen bearbeitete Einträge bleiben unverändert.', 4000);
  } catch (e) {
    if (cur === board) {
      from.push(entry);
      toast('Buddy-Änderung konnte nicht zurückgenommen bzw. wiederhergestellt werden.', 4000, true);
    }
  } finally {
    buddyHistoryBusy = false;
    if (cur === board) {
      editingId = null;
      render();
      refreshReview().catch(() => {});
    }
  }
}
function doUndo() {
  if (buddyHistoryBusy) return;
  if (undoStack.at(-1)?.buddyHistory) return stepBuddyHistory(undoStack, redoStack, 'undo');
  if (!swap(undoStack, redoStack)) toast('Nichts rückgängig zu machen');
  editingId = null;
  render();
}
function doRedo() {
  if (buddyHistoryBusy) return;
  if (redoStack.at(-1)?.buddyHistory) return stepBuddyHistory(redoStack, undoStack, 'redo');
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
        (v.type === 'meta' && (gone.has(v.group) || (!isBuddy(v) && refsOf(v).length && refsOf(v).every(x => gone.has(x))))) ||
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
  // a note that is also about something else stays and only loses what is gone
  for (const [k, v] of [...items]) if (['meta', 'topic'].includes(v.type) && refsOf(v).some(x => gone.has(x))) patch(k, { refs: refsOf(v).filter(x => !gone.has(x)) });
  for (const t of undo) {
    const tg = items.get(t);
    if (tg && AUTOK.includes(tg.role) && !byType('ref').some(x => x.kind === 'ans' && x.dst && x.dst.id === t))
      patch(t, { role: '' });
  }
  commit();
  if (gone.has(sel)) sel = null;
}

