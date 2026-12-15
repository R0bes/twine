/* ================= data model / migration ================= */
/* legacy free-text time (V1/V2) → structured when */
const PARTS = [
  [/fr(ü|ue)h|morgens/, 7],
  [/vormittag/, 10],
  [/mittag/, 12],
  [/nachmittag/, 15],
  [/abend/, 19],
  [/nacht/, 23]
];
function legacyWhen(str0, base) {
  let s = String(str0 || '')
    .toLowerCase()
    .trim();
  if (!s) return null;
  const day = new Date(base || Date.now());
  day.setHours(0, 0, 0, 0);
  let found = false,
    ca = /ca\.|~|gegen|etwa|ungefähr/.test(s),
    h = null,
    mi = 0;
  const dm = s.match(/(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?/);
  if (dm) {
    day.setFullYear(dm[3] ? (dm[3].length === 2 ? 2000 + +dm[3] : +dm[3]) : day.getFullYear(), +dm[2] - 1, +dm[1]);
    found = true;
    s = s.replace(dm[0], ' ');
  }
  if (/vorgestern/.test(s)) {
    day.setDate(day.getDate() - 2);
    found = true;
  } else if (/gestern/.test(s)) {
    day.setDate(day.getDate() - 1);
    found = true;
  }
  let tm = s.match(/(\d{1,2})[:.](\d{2})/);
  if (tm) {
    h = +tm[1];
    mi = +tm[2];
  } else if ((tm = s.match(/halb\s*(\d{1,2})/))) {
    h = (+tm[1] + 23) % 24;
    mi = 30;
  } else if ((tm = s.match(/(\d{1,2})\s*uhr/))) h = +tm[1];
  else
    for (const [re, v] of PARTS)
      if (re.test(s)) {
        h = v;
        ca = true;
        break;
      }
  if (h != null && /abend|nachmittag|nacht/.test(s) && h < 12 && h > 4) h += 12;
  if (h == null && !found) return null;
  return { d: found ? iso(day) : '', tm: h != null && h < 24 && mi < 60 ? pad2(h) + ':' + pad2(mi) : '', ca };
}
function norm(d) {
  const o = { ...d };
  if (['post', 'q', 'agr', 'mark', 'sec'].includes(o.type)) {
    const r = { q: 'frage', agr: 'regel', mark: 'zeitpunkt', sec: 'abschnitt' }[o.type];
    if (o.type === 'mark' || o.type === 'sec') {
      o.title = o.title ?? o.text ?? '';
      o.text = '';
    }
    o.role = o.role || r || '';
    o.type = 'card';
  }
  if (o.type === 'card') {
    if (!isObj(o.when)) {
      o.when = legacyWhen(o.t, o.ts) || { d: '', tm: '', ca: false };
    }
    o.title = str(o.title);
    o.text = str(o.text);
    o.role = ROLES[o.role] !== undefined ? o.role : '';
  }
  if (AGREEABLE.includes(o.type)) {
    o.v = num(o.v) || 1;
    if (!isObj(o.acc)) {
      o.acc = { ...(isObj(o.conf) ? o.conf : {}) };
      const p = ab(o.by);
      if (p && !o.acc[p]) o.acc[p] = o.v;
    }
  }
  return o;
}
