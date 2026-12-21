/* ================= events: canvas ================= */
const pts = new Map();
let bzTmp = null,
  bzDrag = null,
  pillOpen = null,
  viaDrag = null,
  viaTmp = null,
  pinch = null,
  moved = false,
  startC = null,
  linkDrag = null,
  zoomDrag = null,
  railHover = null,
  secDrag = null,
  cmtDrag = null;
vp.addEventListener('contextmenu', e => e.preventDefault());
vp.addEventListener('pointerdown', e => {
  // the logo is the (deliberately quiet) link to the start page: don't capture the pointer for panning
  if (e.target.closest('#head,#transcription-card')) return;
  down = true;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  $('#pop').hidden = true;
  if (pts.size === 2) {
    const [p1, p2] = [...pts.values()];
    pinch = { d: Math.hypot(p1.x - p2.x, p1.y - p2.y), cx: (p1.x + p2.x) / 2, cy: (p1.y + p2.y) / 2 };
    pan = null;
    zoomDrag = null;
    return;
  }
  {
    const hb = e.target.closest('.hv [data-act]');
    if (hb && me && e.button === 0) {
      const id = hb.closest('.it').dataset.id,
        act = hb.dataset.act,
        f = hb.dataset.f,
        m = hb.dataset.m;
      sel = id;
      render();
      const nb = world.querySelector(
        `.it[data-id="${CSS.escape(id)}"] [data-act="${act}"]${f ? `[data-f="${f}"]` : ''}${m ? `[data-m="${m}"]` : ''}`
      );
      if (nb) nb.click();
      e.preventDefault();
      return;
    }
  }
  {
    const rf = e.target.closest('.rio');
    if (rf && e.button === 0) {
      refFocus = refFocus === rf.dataset.rio ? null : rf.dataset.rio;
      e.preventDefault();
      e.stopPropagation();
      render();
      return;
    }
  }
  {
    const ao = e.target.closest('[data-artopen]');
    if (ao && me && e.button === 0) {
      const id = ao.dataset.artopen;
      sel = id;
      render();
      roleOpen = 'art';
      render();
      e.preventDefault();
      return;
    }
  }
  moved = false;
  startC = { x: e.clientX, y: e.clientY };
  const t = e.target,
    g = t.closest('.grip'),
    rh = t.closest('.rh');
  if (e.button === 2 && (linkFrom || linkDrag)) {
    linkDrag = null;
    cancelLink();
    e.preventDefault();
    return;
  }
  if (e.button === 1 || e.button === 2) {
    zoomDrag = { y: e.clientY, cx: e.clientX, cy: e.clientY, s: view.s };
    try {
      vp.setPointerCapture(e.pointerId);
    } catch (x) {}
    e.preventDefault();
    return;
  }
  {
    const bh = t.closest('[data-bh]');
    if (bh && e.button === 0 && me) {
      const rid = bh.dataset.ref,
        r0 = items.get(rid),
        g0 = geo.get(rid);
      if (r0 && g0) {
        const a = anchorRect(r0.src.id, new Set()),
          b = anchorRect(r0.dst.id, new Set());
        if (a && b) {
          let bz = clone(bzOf(r0) || bzFrom(g0, a, b));
          let key = bh.dataset.bh;
          if (key[0] === '+') {
            const k = +key.slice(1),
              G = bzRoute(bz, a, b),
              A = G.bzA,
              n0 = A[k],
              n1 = A[k + 1],
              L = (u, v, t) => ({ x: u.x + (v.x - u.x) * t, y: u.y + (v.y - u.y) * t }),
              p01 = L(n0.p, n0.o, 0.5),
              p12 = L(n0.o, n1.i, 0.5),
              p23 = L(n1.i, n1.p, 0.5),
              pa = L(p01, p12, 0.5),
              pb = L(p12, p23, 0.5),
              m = L(pa, pb, 0.5);
            // exact split: the curve keeps its shape, a new node appears in the middle
            if (k === 0) bz.t0 = { dx: p01.x - n0.p.x, dy: p01.y - n0.p.y };
            else {
              const nn = bz.nodes[k - 1];
              nn.ox = p01.x - n0.p.x;
              nn.oy = p01.y - n0.p.y;
            }
            if (k + 1 === A.length - 1) bz.t1 = { dx: p23.x - n1.p.x, dy: p23.y - n1.p.y };
            else {
              const nn = bz.nodes[k];
              nn.ix = p23.x - n1.p.x;
              nn.iy = p23.y - n1.p.y;
            }
            bz.nodes = bz.nodes || [];
            bz.nodes.splice(k, 0, {
              dx: m.x - G.mid.x,
              dy: m.y - G.mid.y,
              ix: pa.x - m.x,
              iy: pa.y - m.y,
              ox: pb.x - m.x,
              oy: pb.y - m.y
            });
            key = 'p' + (k + 1);
          }
          pillOpen = null;
          bzDrag = { id: rid, key, bz, a, b };
          bzTmp = { id: rid, bz };
          try {
            vp.setPointerCapture(e.pointerId);
          } catch (x) {}
          e.preventDefault();
          renderLines();
          $('#rpop').innerHTML = '';
          return;
        }
      }
    }
  }
  {
    const pg = t.closest('.pill,.rgrip,.vh');
    if (pg && e.button === 0 && me) {
      const rid = pg.dataset.ref || pg.dataset.rid,
        r0 = items.get(rid);
      if (r0) {
        const a = anchorRect(r0.src.id, new Set()),
          b = anchorRect(r0.dst.id, new Set()),
          mid = a && b ? { x: (a.x + a.w / 2 + b.x + b.w / 2) / 2, y: (a.y + a.h / 2 + b.y + b.h / 2) / 2 } : null,
          vs = viasOf(r0).map(v => ({ ...v }));
        let mode = 'pt',
          idx = -1,
          ex = null;
        if (pg.classList.contains('te')) {
          mode = 't' + pg.dataset.te;
          ex = { x: +pg.dataset.ex, y: +pg.dataset.ey };
        } else if (pg.classList.contains('vh')) {
          const v = pg.dataset.vi;
          if (v[0] === '+') {
            mode = 'ins';
            idx = +v.slice(1);
          } else {
            mode = 'via';
            idx = +v;
          }
        }
        viaDrag = { id: rid, mid, vs, idx, mode, ex, d: (geo.get(rid) || {}).d };
        try {
          vp.setPointerCapture(e.pointerId);
        } catch (x) {}
        e.preventDefault();
        return;
      }
    }
  }
  if (rh && e.button === 0) {
    rh.classList.add('on');
    linkDrag = { from: rh.dataset.rh, kind: rh.dataset.ans ? 'ans' : '' };
    linkFrom = linkDrag.from;
    linkKind = linkDrag.kind;
    lastPt = toWorld(e.clientX, e.clientY);
    try {
      vp.setPointerCapture(e.pointerId);
    } catch (x) {}
    e.preventDefault();
    return;
  }
  const sh = t.closest('.sech');
  if (sh && e.button === 0) {
    const dl = document.createElement('div');
    dl.id = 'dropline';
    world.appendChild(dl);
    secDrag = { id: sh.dataset.id, w: sh.dataset.sech, dl };
    try {
      vp.setPointerCapture(e.pointerId);
    } catch (x) {}
    e.preventDefault();
    return;
  }
  const cbx = t.closest('#cmts .cb');
  if (cbx && me && e.button === 0 && !t.closest('button,textarea,[contenteditable]') && !linkFrom) {
    const p0 = toWorld(e.clientX, e.clientY);
    cmtDrag = {
      id: cbx.dataset.cmt,
      el: cbx,
      dx: p0.x - parseFloat(cbx.style.left),
      dy: p0.y - parseFloat(cbx.style.top),
      // the title of an analysis takes all its notes along
      with: items.get(cbx.dataset.cmt)?.type === 'group'
        ? groupMembers(cbx.dataset.cmt).map(id => $('#cmts').querySelector(`.cb[data-cmt="${CSS.escape(id)}"]`)).filter(Boolean)
          .map(el => ({ el, id: el.dataset.cmt, ox: parseFloat(el.style.left) - parseFloat(cbx.style.left), oy: parseFloat(el.style.top) - parseFloat(cbx.style.top) }))
        : []
    };
    try {
      vp.setPointerCapture(e.pointerId);
    } catch (x) {}
    e.preventDefault();
    return;
  }
  if (g && e.button === 0 && !g.classList.contains('fix') && !g.closest('#flow')) {
    startDrag(e, g.closest('.it'));
    return;
  }
  if (!t.closest('.it,[data-ref],.cb,button,textarea,input,.ins,.refpop')) {
    const ae = document.activeElement;
    if (ae && ae !== document.body && (world.contains(ae) || ae.closest('#bbox'))) ae.blur();
    pan = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
    vp.classList.add('panning');
    try {
      vp.setPointerCapture(e.pointerId);
    } catch (x) {}
    e.preventDefault();
  }
});
vp.addEventListener('pointermove', e => {
  const p = toWorld(e.clientX, e.clientY);
  if (room && cur) presenceSoon(p);
  if (linkFrom) {
    lastPt = p;
    placeHlDot();
  }
  if (linkFrom) {
    lastPt = p;
    const el = document.elementFromPoint(e.clientX, e.clientY),
      tid = el && world.contains(el) ? targetId(el, true) : null;
    setCand(tid && tid !== linkFrom ? tid : null);
    railHover = tid ? null : railCand(p);
    if (railHover && railHover.id) {
      setCand(railHover.id === linkFrom ? null : railHover.id);
      if (railHover.id === linkFrom) railHover = null;
    }
    renderLines({ from: linkFrom, ...p, rail: railHover && railHover.ts ? railHover : null });
  }
  if (!pts.has(e.pointerId)) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (startC && Math.hypot(e.clientX - startC.x, e.clientY - startC.y) > 4) moved = true;
  if (pinch && pts.size === 2) {
    const [p1, p2] = [...pts.values()];
    const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
    zoomAt(pinch.cx, pinch.cy, d / pinch.d);
    pinch.d = d;
    return;
  }
  if (zoomDrag) {
    const ts = zoomDrag.s * Math.exp((zoomDrag.y - e.clientY) * 0.008);
    zoomAt(zoomDrag.cx, zoomDrag.cy, ts / view.s);
    return;
  }
  if ((drag || cmtDrag || secDrag) && e.buttons & 2) {
    cancelDrag();
    return;
  }
  if (linkDrag && e.buttons & 2) {
    linkDrag = null;
    cancelLink();
    return;
  }
  if (bzDrag) {
    if (e.buttons & 2) {
      bzDrag = null;
      bzTmp = null;
      renderLines();
      return;
    }
    const p = toWorld(e.clientX, e.clientY),
      bd = bzDrag,
      bz = clone(bd.bz),
      G = bzRoute(bz, bd.a, bd.b),
      A = G.bzA,
      ty = bd.key[0],
      k = +bd.key.slice(1),
      last = A.length - 1;
    if (ty === 'p') {
      if (k === 0) {
        const q = rayRect(bd.a, p);
        bz.P = { fx: (q.x - bd.a.x) / bd.a.w, fy: (q.y - bd.a.y) / bd.a.h };
      } else if (k === last) {
        const q = rayRect(bd.b, p);
        bz.Q = { fx: (q.x - bd.b.x) / bd.b.w, fy: (q.y - bd.b.y) / bd.b.h };
      } else {
        const n = bz.nodes[k - 1];
        n.dx = p.x - G.mid.x;
        n.dy = p.y - G.mid.y;
      }
    } else {
      const P = A[k].p,
        v = { x: p.x - P.x, y: p.y - P.y };
      if (k === 0) bz.t0 = { dx: v.x, dy: v.y };
      else if (k === last) bz.t1 = { dx: v.x, dy: v.y };
      else {
        const n = bz.nodes[k - 1],
          L0 = Math.hypot(ty === 'i' ? n.ox : n.ix, ty === 'i' ? n.oy : n.iy),
          L1 = Math.hypot(v.x, v.y) || 1;
        if (ty === 'i') {
          n.ix = v.x;
          n.iy = v.y;
          n.ox = (-v.x / L1) * L0;
          n.oy = (-v.y / L1) * L0;
        } else {
          n.ox = v.x;
          n.oy = v.y;
          n.ix = (-v.x / L1) * L0;
          n.iy = (-v.y / L1) * L0;
        }
      }
    }
    bzTmp = { id: bd.id, bz };
    cancelAnimationFrame(dragRq);
    dragRq = requestAnimationFrame(() => renderLines());
    return;
  }
  if (viaDrag) {
    if (e.buttons & 2) {
      viaDrag = null;
      viaTmp = null;
      renderLines();
      return;
    }
    if (!moved || !viaDrag.mid) return;
    const p = toWorld(e.clientX, e.clientY),
      vd = viaDrag;
    if (vd.mode === 'pt') {
      measP.setAttribute('d', vd.d || '');
      const L = measP.getTotalLength();
      let bt = 0.5,
        bd = 1e9;
      for (let i = 1; i < 60; i++) {
        const q = measP.getPointAtLength((L * i) / 60),
          dd = Math.hypot(q.x - p.x, q.y - p.y);
        if (dd < bd) {
          bd = dd;
          bt = i / 60;
        }
      }
      viaTmp = { id: vd.id, f: { pt: Math.round(bt * 100) / 100 } };
    } else if (vd.mode === 't0' || vd.mode === 't1') {
      const v = { dx: Math.round(p.x - vd.ex.x), dy: Math.round(p.y - vd.ex.y) };
      viaTmp = { id: vd.id, f: { [vd.mode]: v } };
    } else {
      const np = { dx: Math.round(p.x - vd.mid.x), dy: Math.round(p.y - vd.mid.y) },
        vs = vd.vs.slice();
      if (vd.mode === 'ins') vs.splice(vd.idx, 0, np);
      else vs[vd.idx] = np;
      viaTmp = { id: vd.id, f: { vias: vs, via: null } };
    }
    cancelAnimationFrame(dragRq);
    dragRq = requestAnimationFrame(() => relayout());
    return;
  }
  if (cmtDrag) {
    if (moved) {
      const nx = p.x - cmtDrag.dx,
        ny = p.y - cmtDrag.dy;
      cmtDrag.el.classList.add('dragging');
      for (const { el, id, ox, oy } of [{ el: cmtDrag.el, id: cmtDrag.id, ox: 0, oy: 0 }, ...cmtDrag.with]) {
        el.style.left = nx + ox + 'px';
        el.style.top = ny + oy + 'px';
        const anchors = cmtAnch.get(id) || [];
        $('#cmts').querySelectorAll(`[data-teth="${CSS.escape(id)}"]`).forEach(tp => {
          const ar = anchors[Number(tp.dataset.anchor)];
          if (ar) tp.setAttribute('d', tetherD(ar, nx + ox, ny + oy));
        });
      }
      if (cmtRefs()) renderLines();
    }
    return;
  }
  if (secDrag) {
    const o = ordAtY(p.y, secDrag.id);
    let y;
    if (o.el) {
      const r = wrect(o.el);
      y = o.before ? r.y - 6 : r.y + r.h + 5;
    } else y = FY;
    Object.assign(secDrag.dl.style, { left: FX - 8 + 'px', width: FW + 16 + 'px', top: y + 'px' });
    return;
  }
  if (drag) {
    moveDrag(e);
    return;
  }
  if (pan) {
    const x = (view.x = pan.vx + e.clientX - pan.x),
      y = (view.y = pan.vy + e.clientY - pan.y);
    apply();
    // at a limit the drag takes the board with it, so dragging back moves it at once
    pan.vx += view.x - x;
    pan.vy += view.y - y;
  }
});
function endPointer(e) {
  pts.delete(e.pointerId);
  if (pts.size < 2) pinch = null;
  const wasZoom = !!zoomDrag;
  // a press of the right button that moved nothing asks for the menu
  if (zoomDrag && !moved && e.button === 2 && Math.hypot(e.clientX - zoomDrag.cx, e.clientY - zoomDrag.cy) < 5) {
    const under = document.elementFromPoint(e.clientX, e.clientY);
    if (under) ctxAt(under, e.clientX, e.clientY);
  }
  zoomDrag = null;
  if (bzDrag) {
    const bd = bzDrag,
      bt = bzTmp;
    bzDrag = null;
    bzTmp = null;
    if (bt && moved) {
      begin();
      patch(bd.id, { bz: bt.bz, vias: null, via: null, t0: null, t1: null, bend: null });
      commit();
    }
    render();
    return;
  }
  if (viaDrag) {
    const vd = viaDrag,
      vt = viaTmp;
    viaDrag = null;
    viaTmp = null;
    if (moved && vt) {
      begin();
      patch(vd.id, { ...vt.f, bend: null });
      commit();
    } else if (!moved) {
      if (vd.mode === 'pt') {
        sel = vd.id;
        pillOpen = vd.id;
        refEdit = null;
        confirmDel = null;
      }
    }
    render();
    return;
  }
  if (linkDrag) {
    const from = linkDrag.from,
      lk = linkDrag.kind || '';
    linkDrag = null;
    if (!moved) {
      if (lk === 'ans') {
        linkFrom = null;
        linkKind = '';
        tool = 'sel';
        setCand(null);
        newAnswer(from);
        return;
      }
      if ((items.get(from) || {}).type === 'ref') {
        sel = null;
        startLink(from);
        toast('Ziel anklicken oder Text markieren · Rechtsklick oder Esc bricht ab', 0);
        return;
      }
      linkFrom = null;
      linkKind = '';
      tool = 'sel';
      setCand(null);
      replyTo(from, '');
      return;
    }
    const el = document.elementFromPoint(e.clientX, e.clientY),
      id = el && world.contains(el) ? targetId(el, true) : null,
      rc = railHover;
    if (e.ctrlKey || e.metaKey || id === from) {
      setCand(null);
      startLink(from, lk);
      toast('Ziel anklicken oder Text markieren · Rechtsklick oder Esc bricht ab', 0);
      return;
    }
    linkFrom = null;
    linkKind = '';
    tool = 'sel';
    setCand(null);
    railHover = null;
    if (id && id !== from && lk === 'ans') {
      if ((items.get(id) || {}).type !== 'card') toast('Als Antwort bitte eine Karte wählen', 4000, true);
      else {
        const rid = createRef(from, id, 'ans');
        if (rid) {
          sel = from;
          const tg = items.get(id);
          if (tg && (!tg.role || AUTOK.includes(tg.role))) patch(id, { role: ansRole(from) });
        }
      }
    } else if (id && id !== from) {
      const rid = createRef(from, id);
      if (rid) sel = rid;
    } else if (!id && rc && rc.id) {
      if (rc.id !== from) {
        const rid = createRef(from, rc.id);
        if (rid) sel = rid;
      }
    } else if (!id && rc) {
      begin();
      const zid = createRailPoint(rc);
      createRef(from, zid);
      commit();
      sel = zid;
      focusEd = 'ptitle';
    } else if (!id) {
      startLink(from);
      toast('Ziel anklicken oder Text markieren · Rechtsklick oder Esc bricht ab', 0);
      return;
    }
    render();
    return;
  }
  if (cmtDrag) {
    const cd = cmtDrag;
    cmtDrag = null;
    if (moved) {
      const p = toWorld(e.clientX, e.clientY);
      begin();
      for (const { id, ox, oy } of [{ id: cd.id, ox: 0, oy: 0 }, ...cd.with])
        patch(id, { px: Math.round(p.x - cd.dx + ox), py: Math.round(p.y - cd.dy + oy) });
      commit();
      render();
    } else if (items.get(cd.id)?.type !== 'group') {
      const c = items.get(cd.id);
      if (c && !lockedBy(cd.id) && sel !== cd.id) {
        sel = cd.id;
        render();
      }
    }
    return;
  }
  if (secDrag) {
    const sd = secDrag;
    secDrag = null;
    sd.dl.remove();
    if (moved) endSecDrag(sd, toWorld(e.clientX, e.clientY));
    return;
  }
  const wasDrag = !!drag;
  if (drag) endDrag(e);
  pan = null;
  vp.classList.remove('panning');
  if (
    !moved &&
    !wasDrag &&
    !wasZoom &&
    e.type === 'pointerup' &&
    e.button === 0 &&
    !e.target.closest('.it,[data-ref],.cb,button,textarea,input,.ins,.refpop')
  ) {
    if (linkFrom) {
      const rc = railCand(toWorld(e.clientX, e.clientY));
      if (rc && rc.id && !linkKind) {
        const from = linkFrom;
        linkFrom = null;
        tool = 'sel';
        toast('');
        setCand(null);
        if (rc.id !== from) {
          const rid = createRef(from, rc.id);
          if (rid) sel = rid;
        }
        render();
      } else if (rc && !linkKind) {
        const from = linkFrom;
        linkFrom = null;
        tool = 'sel';
        toast('');
        setCand(null);
        begin();
        const zid = createRailPoint(rc);
        createRef(from, zid);
        commit();
        sel = zid;
        focusEd = 'ptitle';
        render();
      } else cancelLink();
    } else if (sel || refFocus) {
      sel = null;
      refFocus = null;
      render();
    }
  }
}
vp.addEventListener('pointerup', endPointer);
vp.addEventListener('pointercancel', endPointer);
addEventListener(
  'pointerup',
  () =>
    setTimeout(() => {
      if (!pts.size) {
        down = false;
        flush();
      }
    }, 60),
  true
);
addEventListener('click', () =>
  setTimeout(() => {
    if (!pts.size) {
      down = false;
      flush();
    }
  }, 0)
);
addEventListener(
  'pointercancel',
  () => {
    pts.clear();
    setTimeout(() => {
      down = false;
      flush();
    }, 60);
  },
  true
);
addEventListener('blur', () => {
  pts.clear();
  pan = null;
  zoomDrag = null;
  down = false;
});
vp.addEventListener(
  'wheel',
  e => {
    // Only a text field with more text than fits keeps the wheel for itself.
    const field = e.target.closest('textarea');
    if (field && field.scrollHeight > field.clientHeight + 1) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey || panMode)
      zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (Math.abs(e.deltaY) >= 40 ? 0.0025 : 0.01)));
    else {
      view.x -= e.deltaX;
      view.y -= e.deltaY;
      apply();
    }
  },
  { passive: false }
);
function targetId(el, forLink) {
  const hlEl = el.closest('.hl'),
    dot = el.closest('[data-ref]'),
    itEl = el.closest('.it'),
    cg = el.closest('.cb'),
    sw = el.closest('.secw');
  if (forLink && el.closest('.refpop')) return null;
  return hlEl
    ? hlEl.dataset.hl.split(' ')[0]
    : dot
      ? dot.dataset.ref
      : itEl
        ? itEl.dataset.id
        : cg
          ? cg.dataset.cmt
          : sw
            ? (sw.querySelector('.r-abschnitt') || {}).dataset?.id || null
            : null;
}
world.addEventListener('click', e => {
  if (e.target.closest('#transcription-card')) return;
  if (moved) return;
  {
    const ck = e.target.closest('.ck');
    if (ck && me) {
      const id = ck.dataset.id,
        it = items.get(id),
        i = +ck.dataset.ck;
      if (it && it.text && '☐☑'.includes(it.text[i])) {
        const ce = world.querySelector(`.ce[data-tx="${CSS.escape(id)}"]`);
        let tx = ce ? ceText(ce) : it.text;
        if (!'☐☑'.includes(tx[i])) tx = it.text;
        const nt = tx.slice(0, i) + (tx[i] === '☐' ? '☑' : '☐') + tx.slice(i + 1);
        patch(id, { text: nt });
        render();
      }
      e.preventDefault();
      return;
    }
  }
  if (e.target.closest('button,textarea,input,.grip,.rh')) return;
  const s = getSelection();
  if (s && !s.isCollapsed) return;
  if (e.target.closest('.refpop')) return;
  const hlEl = e.target.closest('.hl'),
    cg = e.target.closest('.cb');
  let id = null;
  if (hlEl && !linkFrom) {
    const ids = hlEl.dataset.hl.split(' '),
      i = ids.indexOf(sel);
    id = ids[(i + 1) % ids.length];
  } else id = targetId(e.target, !!linkFrom);
  if (items.get(id)?.type === 'group') return;
  if (linkFrom || tool === 'ref') {
    if (!id) {
      if (!railHover) cancelLink();
      return;
    }
    setCand(null);
    if (!linkFrom) {
      sel = id;
      startLink(id);
      return;
    }
    const from = linkFrom,
      kind = linkKind;
    if (kind === 'ans' && (items.get(id) || {}).type !== 'card') {
      toast('Als Antwort bitte eine Karte wählen', 4000, true);
      return;
    }
    if (kind === 'ans' && answersOf(from).some(r => r.dst.id === id)) {
      toast('Ist schon als Antwort verknüpft', 4000, true);
      return;
    }
    linkFrom = null;
    linkKind = '';
    tool = 'sel';
    toast('');
    const rid = createRef(from, id, kind);
    if (rid) sel = kind === 'ans' ? from : rid;
    render();
    return;
  }
  if (id && lockedBy(id) && id !== sel) {
    toast(`${editorName(lockedBy(id))} bearbeitet das gerade.`, 4000, true);
    return;
  }
  const tx = e.target.closest('.tx');
  if (id && id === sel && tx) return;
  if (id && id === sel) {
    const it0 = items.get(id) || {};
    if (it0.type === 'ref' && e.target.closest('.rhit') && me) {
      if (refEdit === id) {
        refEdit = null;
        pillOpen = id;
      } else {
        refEdit = id;
        pillOpen = null;
      }
      render();
      return;
    }
    if (
      it0.type === 'card' &&
      !e.target.closest(
        'button,input,textarea,[contenteditable],.picker,.wrow,[data-act],.rh,.grip,.yy,.hl,.pl,.dfw,.xrow,.ftab,.rio'
      )
    ) {
      sel = null;
      hvKeep = id;
      render();
      return;
    }
  }
  if (id && id !== sel) {
    sel = id;
    confirmDel = null;
    if ((items.get(id) || {}).type === 'ref' && e.target.closest('.rhit')) {
      pillOpen = id;
      refEdit = null;
    }
    render();
  }
});
vp.addEventListener('dblclick', e => {
  {
    const bn = e.target.closest('[data-bh^="p"]');
    if (bn && me) {
      const rid = bn.dataset.ref,
        r0 = items.get(rid),
        k = +bn.dataset.bh.slice(1),
        bz = r0 && bzOf(r0);
      if (bz && k > 0 && k <= (bz.nodes || []).length) {
        const b2 = clone(bz);
        b2.nodes.splice(k - 1, 1);
        begin();
        patch(rid, { bz: b2 });
        commit();
        render();
        return;
      }
    }
  }
  {
    const te = e.target.closest('.vh.te');
    if (te && me) {
      begin();
      patch(te.dataset.ref, { ['t' + te.dataset.te]: null });
      commit();
      render();
      return;
    }
    const vh = e.target.closest('.vh:not(.add):not(.te)');
    if (vh && me) {
      const r0 = items.get(vh.dataset.ref);
      if (r0) {
        const vs = viasOf(r0).slice();
        vs.splice(+vh.dataset.vi, 1);
        begin();
        patch(vh.dataset.ref, { vias: vs.length ? vs : null, via: null });
        commit();
        render();
        return;
      }
    }
    const pg = e.target.closest('.rgrip');
    const rid = pg && pg.dataset.ref,
      r0 = rid && items.get(rid);
    if (r0 && me && (custom(r0) || r0.bend != null || r0.pt != null)) {
      begin();
      patch(rid, { via: null, vias: null, bend: null, t0: null, t1: null, pt: null });
      commit();
      render();
      return;
    }
  }
  // Contributions enter through the Now Card, never by inserting at a canvas coordinate.
});
world.addEventListener('dblclick', e => {
  const t = e.target.closest('.it');
  if (!t || e.target.closest('button,.rh,.ce')) return;
  const it = items.get(t.dataset.id);
  if (it && me && it.type === 'card' && !lockedBy(t.dataset.id)) {
    sel = t.dataset.id;
    focusEd = 'ce:' + sel;
    render();
  }
});

