/* ================= boards & data ================= */
const boardId = new URLSearchParams(location.search).get('b');
function pickBoard() {
  const id = boardId;
  if (id !== cur) {
    cur = id;
    sel = null;
    editingId = null;
    linkFrom = null;
    undoStack = [];
    redoStack = [];
    items = new Map();
    fresh.clear();
    if (unsubItems) unsubItems();
    unsubItems = null;
    if (cur) {
      try {
        const v = JSON.parse(lsG('tw-v2-' + cur) || 'null');
        view =
          v && isFinite(v.x) && isFinite(v.y) && v.s > 0
            ? v
            : innerWidth < 640
              ? { x: 0, y: 60, s: 0.6 }
              : { x: Math.max(70, innerWidth / 2 - FX - FW / 2), y: 186 - FY, s: 1 };
      } catch (e) {
        view = { x: 70, y: 40, s: 1 };
      }
      apply();
      // on a phone, a board without a remembered view opens scaled to the screen width
      if (innerWidth < 640 && !lsG('tw-v2-' + cur)) fitWidthWhenReady(cur);
      unsubItems = db
        .collection('items')
        .where('bid', '==', cur)
        .onSnapshot(
          s => {
            const m = new Map();
            s.docs.forEach(d => {
              const x = d.data();
              if (isObj(x)) m.set(d.id, norm(x));
            });
            for (const id of fresh) if (!m.has(id) && items.has(id)) m.set(id, items.get(id));
            items = m;
            safeRender();
          },
          e =>
            toast(
              e && e.code === 'revoked' ? 'Verbindung zum Speicher verloren.' : 'Board konnte nicht geladen werden.',
              0,
              true
            )
        );
      room && room.presence({ b: cur }).catch(() => {});
    }
  }
  safeRender();
}
let presT = 0,
  presP = null;
function presenceSoon(p) {
  presP = p;
  if (presT) return;
  presT = requestAnimationFrame(() => {
    presT = 0;
    room.presence({ x: Math.round(presP.x), y: Math.round(presP.y), b: cur, p: me || null }).catch(() => {});
  });
}

(async () => {
  if (!boardId) return top.location.replace('/');
  if (!getProfile()) return top.location.replace('/?next=' + encodeURIComponent(boardId));
  renderTools();
  apply();
  const timer = setTimeout(() => toast('Daten noch nicht erreichbar …', 0, true), 10000);
  let why = '';
  const net = await TwineNet.connect(boardId).catch(e => {
    why = e && e.code;
    return null;
  });
  db = net && net.db;
  if (why === 'choose') {
    clearTimeout(timer);
    return chooseSeat(boardId);
  }
  if (!net) {
    clearTimeout(timer);
    toast(why === 'denied' ? 'Kein Zugang zu diesem Board.' : 'Server nicht erreichbar.', 0, true);
    return;
  }
  try {
    adopt = sessionStorage.getItem('tw-adopt') === boardId;
    sessionStorage.removeItem('tw-adopt');
  } catch (e) {}
  net.onSeat(s => {
    seatInfo = s;
    if (me !== s.seat) {
      me = s.seat;
      net.room.presence({ p: me }).catch(() => {});
      syncProfile();
    }
    renderSeat();
    safeRender();
  });
  db.doc('meta/people').onSnapshot(
    s => {
      const d = (s.exists && s.data()) || {};
      for (const x of ['a', 'b']) {
        const v = d[x] || {};
        people[x] = {
          n: String(v.n || DEFAULT_PEOPLE[x].n).slice(0, 40),
          c: okColor(v.c) || DEFAULT_PEOPLE[x].c,
          t: num(v.t)
        };
      }
      peopleLoaded = true;
      syncProfile();
      safeRender();
    },
    () => {}
  );
  db.doc('boards/' + boardId).onSnapshot(
    s => {
      if (!s.exists) return;
      clearTimeout(timer);
      if (!bLoaded) toast('');
      bLoaded = true;
      const doc = { id: boardId, ...s.data() };
      setTimeout(renderTop);
      boards = boards.some(b => b.id === boardId) ? boards.map(b => (b.id === boardId ? doc : b)) : [doc, ...boards];
      pickBoard();
    },
    () => {
      clearTimeout(timer);
      toast('Board konnte nicht geladen werden.', 0, true);
    }
  );
  if (!local) {
    room = net && net.room;
    if (room) {
      room.presence({ p: me || null, b: cur, sel: sel || null }).catch(() => {});
      room.onPeers(
        ch => {
          peers = ch.peers;
          const o = { a: false, b: false },
            lk = new Map();
          peers.forEach(p => {
            const x = p.presence && ab(p.presence.p);
            if (x && !p.sameTab) o[x] = true;
            if (x && !p.isMe && p.presence.b === cur && typeof p.presence.sel === 'string') lk.set(p.presence.sel, x);
          });
          online = o;
          const ch2 = JSON.stringify([...lk]) !== JSON.stringify([...locks]);
          locks = lk;
          if (ch2) safeRender();
          renderCursors();
          renderTop();
        },
        () => {}
      );
    }
  }
})();

/* The board title. It belongs to both persons: once the second seat is taken,
   a new title is a proposal (`prop`) until the other person confirms it. */
function renderTitle(b) {
  if (!b && document.body.classList.contains('entering')) return;
  $('#btw').hidden = !b;
  if (!b) return;
  const prop = isObj(b.prop) && ab(b.prop.by) ? b.prop : null,
    mine = prop && prop.by === me,
    t = $('#bt'),
    p = $('#btp');
  if (document.activeElement !== t) t.value = mine ? str(prop.title) : str(b.title);
  t.readOnly = !me || !!(prop && !mine);
  t.classList.toggle('pending', !!mine);
  p.hidden = !prop || !me;
  if (p.hidden) return;
  const btn = (act, label, sign) => `<button data-t="${act}" title="${label}" aria-label="${label}">${sign}</button>`;
  p.innerHTML = mine
    ? `<span>wartet auf ${esc(pname(other(me)))}</span>${btn('no', 'Zurückziehen', '✕')}`
    : `<span>${esc(pname(prop.by))} schlägt vor: <b>${esc(str(prop.title) || '…')}</b></span>${btn('yes', 'Annehmen', '✓')}${btn('no', 'Ablehnen', '✕')}`;
}
function setTitle(patch) {
  const b = boards.find(x => x.id === cur);
  Object.assign(b, patch);
  w(db.doc('boards/' + cur).update(patch));
  renderTop();
}
$('#bt').addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'Escape') {
    renderTitle({ ...boards.find(x => x.id === cur) });
    e.target.dataset.cancel = '1';
  }
  if (e.key === 'Enter' || e.key === 'Escape') e.target.blur();
});
$('#bt').addEventListener('blur', e => {
  const t = e.target,
    b = boards.find(x => x.id === cur),
    cancel = t.dataset.cancel;
  delete t.dataset.cancel;
  if (!b || !me || t.readOnly || cancel) return renderTop();
  const v = t.value.trim(),
    mine = isObj(b.prop) && b.prop.by === me;
  if (v === str(b.title)) return mine ? setTitle({ prop: null }) : renderTop();
  if (mine && v === b.prop.title) return;
  setTitle(claimed(other(me)) ? { prop: { title: v, by: me } } : { title: v, prop: null });
});
$('#btp').addEventListener('click', e => {
  const a = e.target.closest('[data-t]'),
    b = boards.find(x => x.id === cur);
  if (!a || !b || !isObj(b.prop)) return;
  setTitle(a.dataset.t === 'yes' ? { title: str(b.prop.title), prop: null } : { prop: null });
});

/* Coming from the start page: keep the header exactly where it was there and fade the board in around it. */
const shell = parent.TwineShell;
const headHome = () => ({
  left:
    innerWidth < 640 ? (innerWidth - $('#head').getBoundingClientRect().width) / 2 : Math.max(16, innerWidth / 2 - 370),
  top: 80
});
(() => {
  let title = null;
  try {
    title = sessionStorage.getItem('tw-enter');
    sessionStorage.removeItem('tw-enter');
  } catch (e) {}
  if (title === null || !boardId) return;
  const cl = document.body.classList;
  cl.add('entering', 'arriving');
  $('#btw').hidden = false;
  $('#bt').value = title;
  const t0 = performance.now();
  let touched = false;
  for (const e of ['pointerdown', 'wheel', 'keydown']) addEventListener(e, () => (touched = true), { once: true });
  const step = () => {
    const age = performance.now() - t0;
    if (!touched) {
      view.s = 1;
      apply();
      placeBrand();
      const r = $('#head').getBoundingClientRect();
      view.x += headHome().left - r.left;
      view.y += headHome().top - r.top;
      apply();
    }
    if (cl.contains('entering') && ((bLoaded && age > 350) || age > 2500)) {
      // the header is where the start page has it: show the board, then let the rest fade in
      shell.ready();
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          cl.remove('entering');
          renderTop();
        })
      );
      setTimeout(() => cl.remove('arriving'), 900);
    }
    if (age < 1500 || cl.contains('entering')) requestAnimationFrame(step);
  };
  step();
})();

/* Going back to the start page: the logo travels to its place there first, the card turns back into the pill. */
$('#brand').addEventListener('click', e => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  e.preventDefault();
  const cl = document.body.classList;
  if (cl.contains('leaving')) return;
  cl.add('arriving', 'leaving', 'entering');
  card.go('pill');
  const from = { ...view },
    r = $('#head').getBoundingClientRect(),
    // screen position of the header = view offset + view scale * its place on the canvas
    wx = (r.left - view.x) / view.s,
    wy = (r.top - view.y) / view.s,
    to = { s: 1, x: headHome().left - wx, y: headHome().top - wy },
    end = { left: headHome().left, top: headHome().top },
    t0 = performance.now();
  const step = () => {
    const t = Math.min(1, (performance.now() - t0) / 620),
      k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    view.s = from.s + (to.s - from.s) * k;
    // interpolate the header's screen position, so it moves in a straight line while the zoom changes
    view.x = r.left + (end.left - r.left) * k - wx * view.s;
    view.y = r.top + (end.top - r.top) * k - wy * view.s;
    apply();
    if (t < 1) requestAnimationFrame(step);
  };
  step();
  setTimeout(() => shell.leave($('#bt').value), 680);
});
