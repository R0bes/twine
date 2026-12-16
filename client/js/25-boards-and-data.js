/* ================= boards & data ================= */
let wantBoard = null;
function goBoard(id) {
  wantBoard = id;
  try {
    history.replaceState(null, '', '#b-' + id);
  } catch (e) {}
  pickBoard();
}
function newBoard() {
  if (!db) return;
  const id = uid(),
    today = iso(new Date());
  boards = [{ id, title: '', date: today, ts: Date.now() }, ...boards.filter(b => b.id !== id)];
  w(db.doc('boards/' + id).set({ title: '', date: today, ts: Date.now() }));
  goBoard(id);
}
function delBoard(id) {
  confirmDel = null;
  if (id === cur) [...items.keys()].forEach(k => w(ref(k).delete()));
  else {
    // the items of a board that isn't open are not loaded: fetch them once
    let done = false,
      un = null;
    un = db
      .collection('items')
      .where('bid', '==', id)
      .onSnapshot(s => {
        if (done || s.metadata.fromCache) return;
        done = true;
        s.docs.forEach(d => w(db.doc('items/' + d.id).delete()));
        setTimeout(() => un && un());
      });
  }
  w(db.doc('boards/' + id).delete());
  if (id !== cur) {
    boards = boards.filter(b => b.id !== id);
    return renderTop();
  }
  undoStack = [];
  redoStack = [];
  boards = boards.filter(b => b.id !== id);
  wantBoard = null;
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch (e) {}
  cur = null;
  pickBoard();
}
function pickBoard() {
  const h = location.hash.startsWith('#b-') ? location.hash.slice(3) : '',
    last = lsG('tw-last');
  if (wantBoard && !boards.some(b => b.id === wantBoard)) wantBoard = null;
  const id =
    wantBoard ||
    (boards.some(b => b.id === h) ? h : boards.some(b => b.id === last) ? last : boards[0] ? boards[0].id : null);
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
      lsS('tw-last', cur);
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
              0
            )
        );
      room && room.presence({ b: cur }).catch(() => {});
    }
  }
  safeRender();
}
addEventListener('hashchange', () => {
  if (bLoaded) {
    wantBoard = null;
    pickBoard();
  }
});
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
  renderTools();
  apply();
  const timer = setTimeout(() => toast('Daten noch nicht erreichbar …', 0), 10000);
  let denied = false;
  const net = await TwineNet.connect().catch(e => {
    denied = !!(e && e.code === 'denied');
    return null;
  });
  db = net && net.db;
  if (denied) {
    clearTimeout(timer);
    toast('Kein Zugang – bitte den vollständigen Einladungslink verwenden.', 0);
    return;
  }
  if (!db) {
    db = memDB();
    local = true;
    clearTimeout(timer);
    toast('Vorschau: Inhalte werden hier nicht gespeichert.', 5000);
  }
  db.doc('meta/theme').onSnapshot(
    s => {
      if (!s.exists) return;
      const d = s.data() || {};
      theme = { acc: okColor(d.acc) || undefined, neu: okColor(d.neu) || undefined };
      lsS('tw-theme', JSON.stringify(theme));
      applyTheme();
      drawMini();
    },
    () => {}
  );
  db.doc('meta/people').onSnapshot(
    s => {
      if (s.exists) {
        const d = s.data() || {};
        for (const x of ['a', 'b']) {
          const v = d[x] || {};
          people[x] = { n: String(v.n || people[x].n).slice(0, 40), c: okColor(v.c) || people[x].c, cl: !!v.cl };
        }
      }
      safeRender();
      peopleLoaded = true;
      maybeJoin();
    },
    () => {}
  );
  db.collection('boards')
    .orderBy('ts', 'desc')
    .onSnapshot(
      s => {
        boards = s.docs.map(d => ({ id: d.id, ...d.data() }));
        if (!s.metadata.fromCache || boards.length) {
          clearTimeout(timer);
          if (!bLoaded && !local) toast('');
          bLoaded = true;
        }
        if (bLoaded && !boards.length) {
          newBoard();
          return;
        }
        if (bLoaded) pickBoard();
        else renderTop();
      },
      () => {
        clearTimeout(timer);
        toast('Boards konnten nicht geladen werden.', 0);
      }
    );
  if (!local) {
    dlNS = TwineNet.downloads;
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
