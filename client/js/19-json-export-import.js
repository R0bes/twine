/* ================= JSON export / import ================= */
function boardJSON() {
  const b = boards.find(x => x.id === cur) || {};
  return {
    format: 'timeline-whiteboard',
    version: 3,
    exportedAt: new Date().toISOString(),
    board: { id: cur, title: b.title || '', date: b.date || '' },
    people: clone(people),
    items: [...items].map(([id, v]) => {
      const o = { id, ...clone(v) };
      delete o.bid;
      return o;
    })
  };
}
async function exportJSON() {
  if (!cur) return;
  const txt = JSON.stringify(boardJSON(), null, 2),
    b = boards.find(x => x.id === cur) || {};
  const name = ((b.title || 'board').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'board') + '.json';
  if (dlNS) {
    try {
      await dlNS.save({ filename: name, data: txt });
      toast('Gespeichert');
      return;
    } catch (e) {
      if (e && e.code === 'declined') return;
      if (e && e.code === 'rate_limited') {
        toast('Bitte kurz warten und erneut versuchen.');
        return;
      }
    }
  }
  try {
    await navigator.clipboard.writeText(txt);
    toast('JSON in die Zwischenablage kopiert', 4000);
  } catch (e) {
    toast('Export hier nicht möglich.');
  }
}
async function importJSON(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    toast('Keine gültige JSON-Datei.');
    return;
  }
  if (!isObj(data) || !Array.isArray(data.items)) {
    toast('Unbekanntes Format: „items“ fehlt.');
    return;
  }
  if (data.items.length > 5000) {
    toast('Zu viele Elemente (max. 5000).');
    return;
  }
  const allowed = new Set(['card', 'ref', 'hl', 'cmt', 'post', 'q', 'agr', 'mark', 'sec']);
  const map = new Map();
  data.items.forEach(x => {
    if (isObj(x) && typeof x.id === 'string') map.set(x.id, uid());
  });
  const bid = uid(),
    bt = isObj(data.board) ? data.board : {};
  const remap = v => (typeof v === 'string' && map.has(v) ? map.get(v) : v);
  const docs = [];
  for (const x of data.items) {
    if (!isObj(x) || !allowed.has(x.type) || !map.has(x.id)) continue;
    const o = clone(x);
    delete o.id;
    o.bid = bid;
    if (o.on) o.on = remap(o.on);
    if (isObj(o.src)) o.src = { id: remap(o.src.id) };
    if (isObj(o.dst)) o.dst = { id: remap(o.dst.id) };
    docs.push([map.get(x.id), o]);
  }
  toast(`Lade ${docs.length} Elemente …`, 0);
  await w(
    db.doc('boards/' + bid).set({
      title: (str(bt.title) || 'Import') + ' (Import)',
      date: /^\d{4}-\d{2}-\d{2}$/.test(bt.date || '') ? bt.date : '',
      ts: Date.now()
    })
  );
  for (let i = 0; i < docs.length; i += 20)
    await Promise.all(docs.slice(i, i + 20).map(([id, o]) => w(ref(id).set(o))));
  toast(`${docs.length} Elemente als neues Board geladen`);
  goBoard(bid);
}
$('#impf').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > 20e6) {
    toast('Datei zu groß.');
    return;
  }
  importJSON(await f.text());
});
