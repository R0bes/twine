/* ================= state ================= */
let db = null,
  room = null,
  dlNS = null,
  local = false;
let me = '',
  seatInfo = null; // { seat, kind, seats, invites, joined }, pushed by the server
// in shared mode this device stands for both people: `me` stays the seat, but nothing is done in its name
let shared = false;
const SHARED = 's';
const actor = () => (shared ? SHARED : me);
const author = () => (shared && spk) || me; // whose words are being added
const actorOf = p => (p === SHARED ? p : ab(p));
const ownAcc = v => (shared ? {} : { [me]: v });
function notPersonal() {
  if (shared) toast('Das geht nur, wenn das Gerät auf „Nur ich“ steht.', 4000);
  return shared;
}
const DEFAULT_PEOPLE = { a: { n: 'Person A', c: PERSON_COLORS[5] }, b: { n: 'Person B', c: PERSON_COLORS[3] } };
let people = clone(DEFAULT_PEOPLE);
const claimed = x => !!(seatInfo && seatInfo.seats[x]);
// write this browser's name and colour into its seat, unless another device of the same person has newer ones
let adopt = false;
function syncProfile() {
  const p = getProfile();
  if (!me || !p || !db || !peopleLoaded) return;
  const s = people[me];
  if (s.t && (adopt || s.t > p.t)) {
    adopt = false;
    if (PERSON_COLORS.includes(s.c)) return setProfile(s.n, s.c, s.t);
  }
  if (s.n === p.n && s.c === p.c && s.t === p.t) return;
  people[me] = { n: p.n, c: p.c, t: p.t };
  w(db.doc('meta/people').set(people));
}
let peopleLoaded = false;
let boards = [],
  bLoaded = false,
  cur = null,
  items = new Map(),
  unsubItems = null,
  times = new Map();
let view = { x: 70, y: 30, s: 1 },
  tool = 'sel',
  sel = null,
  editingId = null,
  linkFrom = null,
  linkKind = '',
  showRefs = true,
  showAgp = false;
const RDEF = { fc: true, tc: true, fh: true, th: true, sel: false, al: 1, ali: 0.4 };
const refsHidden = () => refShow.sel || !(refShow.fc || refShow.tc || refShow.fh || refShow.th);
let refShow = (() => {
  try {
    const o = JSON.parse(lsG('tw-refs2') || '{}');
    return Object.assign({ ...RDEF }, o);
  } catch (e) {
    return { ...RDEF };
  }
})();
const anyRef = () => refShow.fc || refShow.tc || refShow.fh || refShow.th;
const saveRefShow = () => {
  showRefs = anyRef();
  lsS('tw-refs2', JSON.stringify(refShow));
};
const refFiltered = () =>
  !(refShow.fc && refShow.tc && refShow.fh && refShow.th) ||
  refShow.sel ||
  num(refShow.al) < 1 ||
  Math.abs(num(refShow.ali) - 0.4) > 0.01;
let fresh = new Set(),
  undoStack = [],
  redoStack = [],
  txBuf = null,
  confirmDel = null,
  pendingIns = null;
let panMode = false,
  ctrlPan = false;
function applyPanMode() {
  const on = panMode || ctrlPan;
  vp.classList.toggle('panonly', on);
  const b = $('#panb');
  if (b) {
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(panMode));
  }
}
addEventListener('keydown', e => {
  if ((e.key === 'Control' || e.key === 'Meta') && !drag && !linkFrom) {
    ctrlPan = true;
    applyPanMode();
  }
});
addEventListener('keyup', e => {
  if (e.key === 'Control' || e.key === 'Meta') {
    ctrlPan = false;
    applyPanMode();
  }
});
addEventListener('blur', () => {
  ctrlPan = false;
  applyPanMode();
});
let pending = false,
  down = false,
  rendering = false,
  drag = null,
  pan = null,
  peers = [],
  online = { a: false, b: false };
const vp = $('#vp'),
  world = $('#world');
// everybody appears in the colour they chose; if both chose the same, the other one is shown in the opposite colour
const pc = p => {
  if (!people[p]) return '#888';
  const own = x => (PERSON_COLORS.includes(people[x].c) ? people[x].c : DEFAULT_PEOPLE[x].c),
    c = own(p);
  return me && p !== me && c === own(me) ? PERSON_COLORS[(PERSON_COLORS.indexOf(c) + 3) % 6] : c;
};
const pname = p => p === SHARED ? 'Gemeinsames Gerät' : (p ? (people[p] && people[p].n) || '?' : '');
const initials = n => {
  const w = String(n).trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '?')[0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
};
let toastT;
function toast(t, ms = 2600, alert = false) {
  const T = $('#toast');
  T.classList.toggle('alert', !!alert && !!t);
  if (alert && t) {
    T.innerHTML = ic('broken') + '<span>' + esc(t) + '</span>';
  } else T.textContent = t;
  clearTimeout(toastT);
  if (ms)
    toastT = setTimeout(() => {
      T.textContent = '';
      T.classList.remove('alert');
    }, ms);
}
