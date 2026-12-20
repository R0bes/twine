/* ================= boards & data ================= */
const boardId = new URLSearchParams(location.search).get('b');
function pickBoard() {
  const id = boardId;
  if (id !== cur) {
    stopSourceAudio();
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
      sizeBoard();
      try {
        const v = JSON.parse(lsG('tw-v2-' + cur) || 'null');
        view =
          v && isFinite(v.x) && isFinite(v.y) && v.s > 0
            ? { x: v.widthLayout ? v.x : homeX(), y: v.y, s: v.s }
            : { x: homeX(), y: 90 - FY, s: 1 };
      } catch (e) {
        view = { x: homeX(), y: 40, s: 1 };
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
            applySnapshot(m);
            if (sourcePlayback && !items.has(sourcePlayback.cardId)) stopSourceAudio();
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
    room.presence({ x: Math.round(presP.x), y: Math.round(presP.y), b: cur, p: actor() || null }).catch(() => {});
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
      net.room.presence({ p: actor() }).catch(() => {});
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
      room.presence({ p: actor() || null, b: cur, sel: sel || null }).catch(() => {});
      room.onPeers(
        ch => {
          peers = ch.peers;
          const o = { a: false, b: false },
            lk = new Map();
          peers.forEach(p => {
            const x = p.presence && ab(p.presence.p);
            if (ab(x) && !p.sameTab) o[x] = true;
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

function renderTitle(b) {
  if (!b && document.body.classList.contains('entering')) return;
  $('#btw').hidden = !b;
  if (!b) return;
  const title = $('#bt');
  if (document.activeElement !== title) title.value = str(b.title);
  title.readOnly = !me;
}
$('#bt').addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'Escape') e.target.dataset.cancel = '1';
  if (e.key === 'Enter' || e.key === 'Escape') e.target.blur();
});
$('#bt').addEventListener('blur', e => {
  const title = e.target;
  const board = boards.find(x => x.id === cur);
  const cancel = title.dataset.cancel;
  delete title.dataset.cancel;
  if (!board || !me || title.readOnly || cancel) return renderTop();
  const next = title.value.trim();
  if (next === str(board.title)) return renderTop();
  board.title = next;
  w(db.doc('boards/' + cur).update({ title: next, prop: null }));
  renderTop();
});

/* Coming from the start page: the title starts where it was there, then flies into the header bar while the board
   fades in around it. */
const shell = parent.TwineShell;
const headHome = () => ({
  left: innerWidth < 640 ? (innerWidth - $('#head').offsetWidth) / 2 : Math.max(16, innerWidth / 2 - 370),
  top: 80
});
const titleHome = () => document.body.style.setProperty('--home-x', headHome().left + 'px');
(() => {
  let title = null;
  try {
    title = sessionStorage.getItem('tw-enter');
    sessionStorage.removeItem('tw-enter');
  } catch (e) {}
  if (title === null || !boardId) return;
  const cl = document.body.classList;
  cl.add('entering', 'arriving', 'titlebig');
  $('#btw').hidden = false;
  $('#bt').value = title;
  titleHome();
  const t0 = performance.now();
  const step = () => {
    const age = performance.now() - t0;
    titleHome();
    if ((bLoaded && age > 350) || age > 2500) {
      // the title is where the start page has it: show the board, then let it fly and the rest fade in
      shell.ready();
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          cl.remove('entering', 'titlebig');
          renderTop();
        })
      );
      setTimeout(() => cl.remove('arriving'), 900);
    } else requestAnimationFrame(step);
  };
  step();
})();

/* Going back to the start page: the title flies to its place there first, the card turns back into the pill. */
$('#brand').addEventListener('click', e => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  e.preventDefault();
  const cl = document.body.classList;
  if (cl.contains('leaving')) return;
  titleHome();
  cl.add('arriving', 'leaving', 'entering', 'titlebig');
  card.go('pill');
  setTimeout(() => shell.leave($('#bt').value), 680);
});
