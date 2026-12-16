/* ================= state ================= */
let db = null,
  room = null,
  dlNS = null,
  local = false;
// switching to the other person is only for local testing (no server) or with localStorage tw-dev=1
const devMode = () => local || lsG('tw-dev') === '1';
let me = ab(lsG('tw-me'));
let people = { a: { n: 'Person A', c: '#d6336c' }, b: { n: 'Person B', c: '#1c7ed6' } },
  peopleLoaded = false;
// first visit via the invite link: pick a name and a colour the other person doesn't use
const claimed = x => !!(people[x].cl || (people[x].n && !/^Person [AB]$/.test(people[x].n)));
function maybeJoin() {
  if (me || !peopleLoaded || $('#join')) return;
  const free = ['a', 'b'].filter(x => !claimed(x)),
    ov = document.createElement('div');
  ov.id = 'join';
  document.body.appendChild(ov);
  if (!free.length) {
    ov.innerHTML = `<div class="jc"><div class="jt">Wer bist du?</div><div class="jrow">${['a', 'b'].map(x => `<button class="jp" data-jp="${x}" style="--pc:${pc(x)}"><i></i>${esc(pname(x))}</button>`).join('')}</div></div>`;
    ov.addEventListener('click', e => {
      const b = e.target.closest('[data-jp]');
      if (!b) return;
      me = b.dataset.jp;
      lsS('tw-me', me);
      ov.remove();
      room && room.presence({ p: me }).catch(() => {});
      render();
    });
    return;
  }
  const slot = free[0],
    oth = slot === 'a' ? 'b' : 'a',
    taken = claimed(oth) ? people[oth].c : null;
  // the second person is offered the colour 120° away from the first one
  const sug = taken ? rotateHue(taken, 120) : null,
    opts = sug ? [sug, ...PCOLS.filter(c => c !== sug)] : PCOLS;
  let col = opts.find(c => c !== taken);
  ov.innerHTML = `<div class="jc"><div class="jline"><i class="jdot"></i><input id="jn" placeholder="Name" maxlength="40" aria-label="Name"><button class="jgo" data-jgo="1" title="Los" aria-label="Los">${ic('cr')}</button></div><div class="jpal">${opts.map(c => `<button data-jc="${c}" style="--hc:${c}" ${c === taken ? 'disabled aria-label="vergeben"' : `aria-label="Farbe ${c}"`}></button>`).join('')}<label title="Beliebige Farbe"><input type="color" id="jcol" value="${col}" aria-label="Beliebige Farbe"></label></div></div>`;
  const tint = () => {
    ov.style.setProperty('--pc', col);
    ov.querySelectorAll('[data-jc]').forEach(b => b.classList.toggle('on', b.dataset.jc === col));
  };
  const go = () => {
    const n = ($('#jn').value || '').trim();
    if (!n) {
      $('#jn').focus();
      return;
    }
    // decide the slot on submit, not when the dialog opened: the other person may have joined meanwhile
    const fr = ['a', 'b'].filter(x => !claimed(x));
    if (!fr.length) {
      ov.remove();
      maybeJoin();
      return;
    }
    const s = fr[0],
      o = s === 'a' ? 'b' : 'a';
    if (claimed(o) && people[o].c === col) col = PCOLS.find(c => c !== people[o].c);
    const np = clone(people);
    np[s] = { n, c: col, cl: true };
    me = s;
    lsS('tw-me', me);
    if (db) w(db.doc('meta/people').set(np));
    // suggestion accepted: the third corner of the triad becomes the accent, unless one was chosen already
    if (col === sug && !theme.acc) {
      theme = { ...theme, acc: rotateHue(taken, 240) };
      lsS('tw-theme', JSON.stringify(theme));
      applyTheme();
      if (db) w(db.doc('meta/theme').set(JSON.parse(JSON.stringify(theme))));
    }
    people = np;
    ov.remove();
    room && room.presence({ p: me }).catch(() => {});
    render();
  };
  tint();
  setTimeout(() => $('#jn') && $('#jn').focus(), 0);
  ov.addEventListener('input', e => {
    if (e.target.id !== 'jcol') return;
    if (isGrey(e.target.value)) return toast('Grau gehört der App');
    col = e.target.value;
    tint();
  });
  ov.addEventListener('click', e => {
    const c = e.target.closest('[data-jc]');
    if (c && !c.disabled) {
      col = c.dataset.jc;
      tint();
    }
    if (e.target.closest('[data-jgo]')) go();
  });
  ov.addEventListener('keydown', e => {
    if (e.key === 'Enter') go();
  });
}
let renaming = null,
  boards = [],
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
const pc = p => okColor(people[p] && people[p].c) || '#888';
const pname = p => (p ? (people[p] && people[p].n) || '?' : '');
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
