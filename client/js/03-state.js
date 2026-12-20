/* ================= state ================= */
let db = null,
  room = null,
  dlNS = null,
  local = false;
let me = '',
  seatInfo = null; // { seat, kind, seats, invites, joined }, pushed by the server
const author = () => spk || 'a';
const DEFAULT_PEOPLE = { a: { n: 'Person A', c: PERSON_COLORS[5] }, b: { n: 'Person B', c: PERSON_COLORS[3] } };
let people = clone(DEFAULT_PEOPLE);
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
  showRefs = true;

let sideComments = lsG('tw-comments-side') === '1';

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
  peers = [];
const vp = $('#vp'),
  world = $('#world');
const pc = p => people[p]?.c || '#888';
const editorName = peer => String(peer?.presence?.name || 'Ein anderes Gerät').slice(0, 40);
const editorColor = peer => okColor(peer?.presence?.color) || '#888';
const pname = p => p ? people[p]?.n || '?' : '';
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

