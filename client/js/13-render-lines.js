/* ================= render: lines ================= */
let geo = new Map();
function anchorRect(id, stack) {
  const it = items.get(id);
  if (!it) return null;
  if (it.type === 'ref') {
    const pr = pillRect.get(id);
    if (pr) return pr;
    const g = refGeo(id, stack);
    return g ? { x: g.mx - 12, y: g.my - 12, w: 24, h: 24 } : null;
  }
  let el = null;
  if (it.type === 'hl') {
    el = world.querySelector(`.hl[data-hl~="${CSS.escape(id)}"]`);
    if (!el) el = world.querySelector(`.it[data-id="${CSS.escape(it.on || '')}"]`);
  } else if (it.type === 'meta' || it.type === 'group') {
    el = world.querySelector(`.cb[data-cmt="${CSS.escape(id)}"]`);
    // hidden: what points to it points to what it is about
    if (!el && it.type === 'meta' && !stack.has(id)) {
      const next = new Set(stack).add(id);
      for (const target of refsOf(it)) {
        const r = anchorRect(target, next);
        if (r) return r;
      }
      return null;
    }
  }
  else el = world.querySelector(`.it[data-id="${CSS.escape(id)}"]`);
  // hidden: the line that stands for it
  const card = it.type === 'hl' ? it.on : id;
  if (!el && runOf.has(card)) el = world.querySelector(`.hidrun[data-run="${CSS.escape(runOf.get(card))}"]`);
  return el ? wrect(el) : null;
}
function side(a, b) {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 },
    bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  if (b.x > a.x + a.w) return { x: a.x + a.w, y: ac.y, dx: 1, dy: 0 };
  if (b.x + b.w < a.x) return { x: a.x, y: ac.y, dx: -1, dy: 0 };
  return bc.y > ac.y ? { x: ac.x, y: a.y + a.h, dx: 0, dy: 1 } : { x: ac.x, y: a.y, dx: 0, dy: -1 };
}
// markings leave through the gap next to their card and only then swing out; neighbours connect directly
// end a cubic with a short straight piece along its final direction: the arrow base then sits on the line
function cEnd(c2, q, L = 9) {
  const dx = q.x - c2.x,
    dy = q.y - c2.y,
    n = Math.hypot(dx, dy) || 1,
    ex = q.x - (dx / n) * L,
    ey = q.y - (dy / n) * L;
  return { c2x: c2.x + (ex - q.x) * 0.0, ex, ey, s: ` L${q.x},${q.y}` };
}
let pillRect = new Map(),
  endSlots = new Map();
const measP = (() => {
  const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sv.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden');
  const pa = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  sv.appendChild(pa);
  document.body.appendChild(sv);
  return pa;
})();
function placePill(id, g, w, placed) {
  const rr = items.get(id),
    fixT =
      viaTmp && viaTmp.id === id && viaTmp.f.pt != null
        ? viaTmp.f.pt
        : rr && rr.pt != null
          ? clamp(num(rr.pt), 0.03, 0.97)
          : null;
  measP.setAttribute('d', g.d);
  let L = 0;
  try {
    L = measP.getTotalLength();
  } catch (e) {}
  const at = t => {
    if (!L) return { x: g.mx, y: g.my };
    const p = measP.getPointAtLength(L * t);
    return { x: p.x, y: p.y };
  };
  const hit = q =>
    placed.some(o => q.x < o.x + o.w + 4 && q.x + q.w + 4 > o.x && q.y < o.y + o.h + 4 && q.y + q.h + 4 > o.y);
  let best = null;
  for (const t of fixT != null ? [fixT] : [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73, 0.2, 0.8]) {
    const p = at(t),
      q = { x: p.x - 12, y: p.y - 12, w, h: 24 };
    if (!hit(q)) {
      best = q;
      break;
    }
    if (!best) best = q;
  }
  placed.push(best);
  pillRect.set(id, best);
  g.mx = best.x + 12;
  g.my = best.y + 12;
  g.px = best.x;
  g.py = best.y;
  g.pw = best.w;
}
// spread several references attached to the same marking along its outline
function slotMap() {
  const m = new Map();
  for (const r of byType('ref'))
    for (const k of ['src', 'dst']) {
      const id = r[k] && r[k].id;
      if ((items.get(id) || {}).type !== 'hl') continue;
      if (!m.has(id)) m.set(id, []);
      m.get(id).push(r.id);
    }
  return m;
}
function slotOff(hid, rid) {
  const l = endSlots.get(hid);
  if (!l || l.length < 2) return 0;
  return (l.indexOf(rid) - (l.length - 1) / 2) * 11;
}
// point where a ray from the rect centre towards p leaves the rect, with the outward normal
function rayRect(R0, p, off = 0) {
  const c = { x: R0.x + R0.w / 2, y: R0.y + R0.h / 2 },
    vx = p.x - c.x,
    vy = p.y - c.y;
  const tx = vx ? R0.w / 2 / Math.abs(vx) : 1e9,
    ty = vy ? R0.h / 2 / Math.abs(vy) : 1e9;
  if (tx < ty) {
    const y = clamp(c.y + vy * tx + off, R0.y + 2, R0.y + R0.h - 2);
    return { x: c.x + vx * tx, y, nx: Math.sign(vx), ny: 0 };
  }
  const x = clamp(c.x + vx * ty + off, R0.x + 3, R0.x + R0.w - 3);
  return { x, y: c.y + vy * ty, nx: 0, ny: Math.sign(vy) || 1 };
}
const endC = (c1, c2, Q, L = 8) => {
  const dx = Q.x - c2.x,
    dy = Q.y - c2.y,
    n = Math.hypot(dx, dy);
  if (n < L + 2) return `C${c1.x},${c1.y} ${c2.x},${c2.y} ${Q.x},${Q.y}`;
  const q2x = Q.x - (dx / n) * L,
    q2y = Q.y - (dy / n) * L;
  return `C${c1.x},${c1.y} ${c2.x},${c2.y} ${q2x},${q2y} L${Q.x},${Q.y}`;
};
// shaping points: offsets from the middle between both ends, so they travel along when cards move
const viasOf = r => (Array.isArray(r.vias) ? r.vias.filter(isObj) : isObj(r.via) ? [r.via] : []);
const custom = r => viasOf(r).length || isObj(r.t0) || isObj(r.t1);
function viaRoute(r, a, b, vs) {
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 },
    cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 },
    mid = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 };
  const V = vs.map(v => ({ x: mid.x + num(v.dx), y: mid.y + num(v.dy) }));
  const t0 = isObj(r.t0) ? { x: num(r.t0.dx), y: num(r.t0.dy) } : null,
    t1 = isObj(r.t1) ? { x: num(r.t1.dx), y: num(r.t1.dy) } : null;
  const P = t0 ? rayRect(a, { x: ca.x + t0.x * 50, y: ca.y + t0.y * 50 }) : rayRect(a, V[0] || cb),
    Q = t1 ? rayRect(b, { x: cb.x + t1.x * 50, y: cb.y + t1.y * 50 }) : rayRect(b, V[V.length - 1] || ca),
    pts = [P, ...V, Q];
  const u = (p, q) => {
    const dx = q.x - p.x,
      dy = q.y - p.y,
      n = Math.hypot(dx, dy) || 1;
    return { x: dx / n, y: dy / n, n };
  };
  const T = pts.map((p, i) => {
    if (i === 0) {
      if (t0) return { x: t0.x * 3, y: t0.y * 3 };
      const d = u(P, pts[1]);
      return { x: (P.nx * 0.55 + d.x * 0.45) * d.n, y: (P.ny * 0.55 + d.y * 0.45) * d.n };
    }
    if (i === pts.length - 1) {
      if (t1) return { x: -t1.x * 3, y: -t1.y * 3 };
      const d = u(pts[i - 1], Q);
      return { x: (-Q.nx * 0.55 + d.x * 0.45) * d.n, y: (-Q.ny * 0.55 + d.y * 0.45) * d.n };
    }
    return { x: (pts[i + 1].x - pts[i - 1].x) / 2, y: (pts[i + 1].y - pts[i - 1].y) / 2 };
  });
  let d = `M${P.x},${P.y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const c1 = { x: pts[i].x + T[i].x / 3, y: pts[i].y + T[i].y / 3 },
      c2 = { x: pts[i + 1].x - T[i + 1].x / 3, y: pts[i + 1].y - T[i + 1].y / 3 };
    d +=
      ' ' +
      (i === pts.length - 2 ? endC(c1, c2, Q) : `C${c1.x},${c1.y} ${c2.x},${c2.y} ${pts[i + 1].x},${pts[i + 1].y}`);
  }
  const h0 = { x: P.x + T[0].x / 3, y: P.y + T[0].y / 3 },
    h1 = { x: Q.x - T[pts.length - 1].x / 3, y: Q.y - T[pts.length - 1].y / 3 };
  const m = V.length ? V[Math.floor((V.length - 1) / 2)] : { x: (P.x + Q.x) / 2, y: (P.y + Q.y) / 2 };
  return { outer: 0, via: true, pts, mid, h0, h1, d, mx: m.x, my: m.y };
}
// explicit curve: attach points relative to their rects, nodes relative to the middle, every control point editable
const bzOf = r => (isObj(r.bz) && isObj(r.bz.P) && isObj(r.bz.Q) ? r.bz : null);
function parsePath(d) {
  const t = (d || '').match(/[MCL]|-?\d*\.?\d+(?:e-?\d+)?/gi) || [];
  let i = 0,
    cur = null,
    cmd = '';
  const segs = [];
  const num2 = () => ({ x: +t[i++], y: +t[i++] });
  while (i < t.length) {
    if (/[MCL]/i.test(t[i])) cmd = t[i++].toUpperCase();
    if (cmd === 'M') {
      cur = num2();
    } else if (cmd === 'C') {
      const c1 = num2(),
        c2 = num2(),
        p = num2();
      segs.push({ p0: cur, c1, c2, p3: p });
      cur = p;
    } else if (cmd === 'L') {
      const p = num2();
      segs.push({
        p0: cur,
        c1: { x: cur.x + (p.x - cur.x) / 3, y: cur.y + (p.y - cur.y) / 3 },
        c2: { x: cur.x + (2 * (p.x - cur.x)) / 3, y: cur.y + (2 * (p.y - cur.y)) / 3 },
        p3: p,
        line: true
      });
      cur = p;
    } else i++;
  }
  // the short straight arrow tail belongs to the last curve
  if (
    segs.length > 1 &&
    segs[segs.length - 1].line &&
    Math.hypot(
      segs[segs.length - 1].p3.x - segs[segs.length - 1].p0.x,
      segs[segs.length - 1].p3.y - segs[segs.length - 1].p0.y
    ) < 12
  ) {
    const l = segs.pop();
    segs[segs.length - 1].p3 = l.p3;
  }
  return segs;
}
function bzFrom(g, a, b) {
  const S = parsePath(g.d);
  if (!S.length) return null;
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 },
    cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 },
    mid = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 };
  const rel = (p, R0) => ({ fx: R0.w ? (p.x - R0.x) / R0.w : 0.5, fy: R0.h ? (p.y - R0.y) / R0.h : 0.5 }),
    P = S[0].p0,
    Q = S[S.length - 1].p3;
  const nodes = S.slice(1).map((sg, k) => {
    const prev = S[k];
    return {
      dx: sg.p0.x - mid.x,
      dy: sg.p0.y - mid.y,
      ix: prev.c2.x - sg.p0.x,
      iy: prev.c2.y - sg.p0.y,
      ox: sg.c1.x - sg.p0.x,
      oy: sg.c1.y - sg.p0.y
    };
  });
  const R4 = o => {
    const n = {};
    for (const k in o) n[k] = typeof o[k] === 'number' ? Math.round(o[k] * 100) / 100 : o[k];
    return n;
  };
  return {
    P: R4(rel(P, a)),
    Q: R4(rel(Q, b)),
    t0: R4({ dx: S[0].c1.x - P.x, dy: S[0].c1.y - P.y }),
    t1: R4({ dx: S[S.length - 1].c2.x - Q.x, dy: S[S.length - 1].c2.y - Q.y }),
    nodes: nodes.map(R4)
  };
}
function bzRoute(bz, a, b) {
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 },
    cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 },
    mid = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 };
  const P = { x: a.x + num(bz.P.fx) * a.w, y: a.y + num(bz.P.fy) * a.h },
    Q = { x: b.x + num(bz.Q.fx) * b.w, y: b.y + num(bz.Q.fy) * b.h };
  const A = [{ p: P, o: { x: P.x + num(bz.t0 && bz.t0.dx), y: P.y + num(bz.t0 && bz.t0.dy) } }];
  for (const n of bz.nodes || []) {
    const p = { x: mid.x + num(n.dx), y: mid.y + num(n.dy) };
    A.push({ p, i: { x: p.x + num(n.ix), y: p.y + num(n.iy) }, o: { x: p.x + num(n.ox), y: p.y + num(n.oy) } });
  }
  A.push({ p: Q, i: { x: Q.x + num(bz.t1 && bz.t1.dx), y: Q.y + num(bz.t1 && bz.t1.dy) } });
  let d = `M${P.x},${P.y}`;
  for (let k = 0; k < A.length - 1; k++)
    d +=
      ' ' +
      (k === A.length - 2
        ? endC(A[k].o, A[k + 1].i, Q)
        : `C${A[k].o.x},${A[k].o.y} ${A[k + 1].i.x},${A[k + 1].i.y} ${A[k + 1].p.x},${A[k + 1].p.y}`);
  return { outer: 0, via: true, bzA: A, mid, d, mx: (P.x + Q.x) / 2, my: (P.y + Q.y) / 2 };
}
// right end of a marking's last line, if nothing follows it on that line (the line can then run in from the side)
function hlEdge(id) {
  const els = [...world.querySelectorAll(`.hl[data-hl~="${CSS.escape(id)}"]`)];
  if (!els.length) return null;
  const last = els[els.length - 1],
    rs = [...last.getClientRects()].filter(r => r.width > 0);
  if (!rs.length) return null;
  const lr = rs[rs.length - 1],
    tx = last.closest('.tx');
  if (!tx) return null;
  const rg = document.createRange();
  rg.setStartAfter(last);
  rg.setEnd(tx, tx.childNodes.length);
  const nx = [...rg.getClientRects()].find(
    r => r.width > 0.5 && r.bottom > lr.top + 2 && r.top < lr.bottom - 2 && r.left >= lr.right - 1
  );
  if (nx) return null;
  const o = world.getBoundingClientRect();
  return { x: (lr.right - o.left) / view.s, y: (lr.top + lr.height / 2 - o.top) / view.s };
}
function hlRoute(r, a, b, sh, dh) {
  const host = x => {
    const it = items.get(x);
    if (!it) return null;
    const cid = it.type === 'hl' ? it.on : it.type === 'card' ? x : null;
    return cid ? world.querySelector(`#flow .it[data-id="${CSS.escape(cid)}"]`) : null;
  };
  const ea = host(r.src.id),
    eb = host(r.dst.id);
  if (!ea || !eb) return null;
  const A = wrect(ea),
    B = wrect(eb),
    down = b.y + b.h / 2 > a.y + a.h / 2,
    E = FX + FW;
  // neighbours: no other card in between (section headers don't count)
  const els = once('cards in order', () =>
      [...$('#flow').querySelectorAll('.it')].filter(x => (items.get(x.dataset.id) || {}).role !== 'abschnitt')
    ),
    ia = els.indexOf(ea),
    ib = els.indexOf(eb);
  const ra = sh ? a : A,
    rb = dh ? b : B,
    ca = { x: ra.x + ra.w / 2, y: ra.y + ra.h / 2 },
    cb = { x: rb.x + rb.w / 2, y: rb.y + rb.h / 2 };
  const oa = sh ? slotOff(r.src.id, r.id) : 0,
    ob = dh ? slotOff(r.dst.id, r.id) : 0;
  const bez = (p0, p1, p2, p3) => ({
    x: 0.125 * p0.x + 0.375 * p1.x + 0.375 * p2.x + 0.125 * p3.x,
    y: 0.125 * p0.y + 0.375 * p1.y + 0.375 * p2.y + 0.125 * p3.y
  });
  if (ia >= 0 && ib >= 0 && Math.abs(ia - ib) <= 1) {
    // direct: leave and enter perpendicular to the outline, the arrow's last bit runs straight
    const P = rayRect(ra, cb, oa),
      Q = rayRect(rb, ca, ob),
      D = Math.hypot(Q.x - P.x, Q.y - P.y),
      k = Math.max(10, D * 0.3),
      ux = (Q.x - P.x) / (D || 1),
      uy = (Q.y - P.y) / (D || 1);
    // leave and enter at a moderate angle: half along the outline normal, half straight at the other end
    const c1 = { x: P.x + (P.nx * 0.6 + ux * 0.4) * k, y: P.y + (P.ny * 0.6 + uy * 0.4) * k },
      c2 = { x: Q.x + (Q.nx * 0.6 - ux * 0.4) * k, y: Q.y + (Q.ny * 0.6 - uy * 0.4) * k },
      m = bez(P, c1, c2, Q);
    return { outer: 0, d: `M${P.x},${P.y} ` + endC(c1, c2, Q), mx: m.x, my: m.y };
  }
  // otherwise slip out through the gap next to the card, bow outside, slip back in
  let d0, yP, yQ, tail;
  const eP = sh ? hlEdge(r.src.id) : null,
    eQ = dh ? hlEdge(r.dst.id) : null;
  if (eP) {
    const P = { x: eP.x + 2, y: eP.y };
    d0 = `M${P.x},${P.y} C${P.x + 24},${P.y} ${E - 24},${P.y} ${E},${P.y}`;
    yP = P.y;
  } else if (sh) {
    const gA = down ? A.y + A.h + 6 : A.y - 6,
      P = rayRect(a, { x: a.x + a.w / 2 + 30, y: gA }, oa),
      k = Math.max(8, Math.abs(gA - P.y) * 0.9);
    d0 = `M${P.x},${P.y} C${P.x + P.nx * k},${P.y + P.ny * k} ${E - 46},${gA} ${E},${gA}`;
    yP = gA;
  } else {
    yP = a.y + a.h * (down ? 0.64 : 0.36);
    d0 = `M${E},${yP}`;
  }
  if (eQ) {
    const Q = { x: eQ.x + 2, y: eQ.y };
    tail = ' ' + endC({ x: E - 24, y: Q.y }, { x: Q.x + 16, y: Q.y }, Q);
    yQ = Q.y;
  } else if (dh) {
    const gB = down ? B.y - 6 : B.y + B.h + 6,
      Q = rayRect(b, { x: b.x + b.w / 2 + 30, y: gB }, ob),
      Q2 = { x: Q.x + Q.nx * 8, y: Q.y + Q.ny * 8 },
      k = Math.max(8, Math.abs(gB - Q2.y) * 0.9);
    tail = ' ' + endC({ x: E - 46, y: gB }, { x: Q.x + Q.nx * k * 0.7 + (E - Q.x) * 0.15, y: Q.y + Q.ny * k }, Q);
    yQ = gB;
  } else yQ = b.y + b.h * (down ? 0.36 : 0.64);
  const dd = r.bend != null ? Math.max(20, num(r.bend)) : Math.min(referenceGutter(), 34 + Math.abs(yQ - yP) * 0.3);
  const fin = tail
    ? `C${E + dd},${yP} ${E + dd},${yQ} ${E},${yQ}${tail}`
    : endC({ x: E + dd, y: yP }, { x: E + dd * 0.6, y: yQ }, { x: E, y: yQ });
  return { outer: dd * 0.75, d: `${d0} ${fin}`, mx: E + dd * 0.75, my: (yP + yQ) / 2 };
}
function refGeo(id, stack = new Set()) {
  if (geo.has(id)) return geo.get(id);
  if (stack.has(id)) return null;
  stack.add(id);
  let r = items.get(id);
  let g = null;
  if (r && viaTmp && viaTmp.id === id) r = { ...r, ...viaTmp.f };
  if (r && bzTmp && bzTmp.id === id) r = { ...r, bz: bzTmp.bz };
  if (r && r.src && r.dst) {
    const a = anchorRect(r.src.id, stack),
      b = anchorRect(r.dst.id, stack);
    if (a && b && bzOf(r)) {
      g = bzRoute(bzOf(r), a, b);
    } else if (a && b && custom(r)) {
      g = viaRoute(r, a, b, viasOf(r));
    } else if (a && b) {
      let p = side(a, b),
        q = side(b, a),
        d,
        outer = 0;
      const inF = x => x.x >= FX - 6 && x.x + x.w <= FX + FW + 6;
      if (inF(a) && inF(b)) {
        const sh = (items.get(r.src.id) || {}).type === 'hl',
          dh = (items.get(r.dst.id) || {}).type === 'hl';
        if (sh || dh) {
          const g2 = hlRoute(r, a, b, sh, dh);
          if (g2) {
            stack.delete(id);
            geo.set(id, g2);
            return g2;
          }
        }
        {
          const dn = b.y + b.h / 2 > a.y + a.h / 2;
          p = { x: FX + FW, y: a.y + a.h * (dn ? 0.64 : 0.36), dx: 1, dy: 0 };
          q = { x: FX + FW, y: b.y + b.h * (dn ? 0.36 : 0.64), dx: 1, dy: 0 };
        }
        d = r.bend != null ? Math.max(20, num(r.bend)) : Math.min(referenceGutter(), 34 + Math.abs(q.y - p.y) * 0.3);
        outer = d * 0.75;
        // markings: run straight out to the card edge first, then the usual bow
      } else d = Math.max(40, Math.hypot(q.x - p.x, q.y - p.y) * 0.35);
      const c1 = { x: p.x + p.dx * d, y: p.y + p.dy * d },
        c2 = { x: q.x + q.dx * d, y: q.y + q.dy * d };
      g = {
        outer,
        d: `M${p.x},${p.y} ` + endC(c1, { x: q.x + (c2.x - q.x) * 0.6, y: q.y + (c2.y - q.y) * 0.6 }, q),
        mx: 0.125 * p.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * q.x,
        my: 0.125 * p.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * q.y
      };
    }
  }
  stack.delete(id);
  geo.set(id, g);
  return g;
}
function related(id) {
  if (!id) return new Set();
  const s = new Set([id]);
  const it = items.get(id);
  if (it && it.type === 'ref') [it.src && it.src.id, it.dst && it.dst.id].forEach(x => x && s.add(x));
  hlsOf(id).forEach(h => s.add(h.id));
  return s;
}
const shade = (hex, f) => {
  const n = parseInt(hex.slice(1), 16),
    c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v * (1 - f)));
  return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
};
// a reference takes the colour of what it starts from: marking, themed card, or the card's author
function entColor(id, depth = 0) {
  const it = items.get(id);
  if (!it) return '#888';
  if (it.type === 'hl') return TINT_LINES[num(it.c) % TINT_LINES.length];
  if (it.type === 'ref') return depth > 4 ? pc(ab(it.by)) : refColor(it, depth + 1);
  const col = colorOf(it);
  return col ? TINT_LINES[TINTS.indexOf(col)] || shade(col, 0.3) : pc(ab(it.by));
}
const refColor = (r, depth = 0) =>
  r.c
    ? TINT_LINES[num(r.c) % TINT_LINES.length]
    : r.kind === 'ans'
      ? AK[kindOf(items.get(r.src && r.src.id) || {})] || AK.frage
      : entColor(r.src && r.src.id, depth);
const renderLines = tmp => withProposals(() => drawLines(tmp));
function drawLines(tmp) {
  geo = new Map();
  const rel = related(sel);
  let h = `<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="16" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs>`;
  pillRect = new Map();
  endSlots = slotMap();
  const vis = [];
  // what leads to a hidden card would only point to a closed line
  const folded = new Set([...runOf.keys()].filter(id => !world.querySelector(`#flow .it[data-id="${CSS.escape(id)}"]`)));
  for (const it of flowItems()) if (!it.draft && sceneHides(it.id)) folded.add(it.id);
  // the full-strength part of each line, on the layer under the cards
  let under = '';
  for (const r of byType('ref')) {
    const isSel = r.id === sel,
      touch = sel && (isSel || rel.has(r.src && r.src.id) || rel.has(r.dst && r.dst.id));
    {
      const k = x => ((items.get(x) || {}).type === 'hl' ? 'h' : 'c'),
        ok = refShow['f' + k(r.src && r.src.id)] && refShow['t' + k(r.dst && r.dst.id)];
      if (!isSel && !sceneShows(r.id) && (!ok || (refShow.sel && !touch))) continue;
    }
    if (!isSel && folded.size && [r.src?.id, r.dst?.id].some(x => folded.has(cardOf(x)))) continue;
    vis.push({ r, isSel, touch });
  }
  // pass 1: everything not ending at another reference; pass 2: those, now aiming at the pills
  const viaRef = v => ['src', 'dst'].some(k => (items.get(v.r[k] && v.r[k].id) || {}).type === 'ref');
  const placed = [];
  const place = v => {
    const g = refGeo(v.r.id);
    if (!g) return;
    const w = v.r.label ? Math.min(220, v.r.label.length * 6.4 + 4) + 44 : 40;
    placePill(v.r.id, g, w, placed);
  };
  vis.filter(v => !viaRef(v)).forEach(place);
  vis.filter(viaRef).forEach(v => {
    geo.delete(v.r.id);
    place(v);
  });
  let pills = '';
  for (const { r, isSel, touch } of vis) {
    const g = geo.get(r.id);
    if (!g) continue;
    const ans = r.kind === 'ans';
    const col = refColor(r);
    const op = sel && !touch ? 0.25 : filtDim(r) ? 0.2 : 1,
      // how much a relation counts is one thing, whether it is selected another
      sw = ({ 1: 1.3, 3: 4.2 }[r.weight] || 2.2) + (isSel ? 1 : touch ? 0.5 : 0),
      dash = r.line === 'dashed' ? ` stroke-dasharray="${sw * 2.5} ${sw * 2.5}"` : '', head = ['plain', 'dashed'].includes(r.line) ? '' : ' marker-end="url(#ah)"';
    const line = o =>
      `<path class="rvis" d="${g.d}" fill="none" stroke="${col}" stroke-width="${sw}" opacity="${o}" stroke-linecap="round"${dash}${head}/>`;
    const rfDim =
      refFocus &&
      !(() => {
        const hs = new Set([
          refFocus,
          ...byType('hl')
            .filter(h => h.on === refFocus)
            .map(h => h.id)
        ]);
        return hs.has(r.src && r.src.id) || hs.has(r.dst && r.dst.id);
      })();
    const al = clamp(num(r.al ?? refShow.al ?? 1), 0.15, 1) * (rfDim ? 0.12 : 1),
      ali = clamp(num(r.ali ?? refShow.ali ?? 0.4), 0, 1);
    // a line runs in full under the cards and, pale, over them
    const prop = propOf.get(r.id), pcls = prop ? (prop.isNew ? ' prop-new' : '') + (prop.del ? ' prop-del' : '') : '';
    if (prop) under += `<path class="prop-line" d="${g.d}"/>`;
    under += `<g class="rg${isSel ? ' rsel' : ''}" data-rid="${esc(r.id)}">`;
    if (ans)
      under += `<path d="${g.d}" fill="none" stroke="${col}" stroke-width="${sw + 6}" opacity="${op * 0.18}" stroke-linecap="round"/>`;
    under += line(op * al) + '</g>';
    h += `<g class="rg${isSel ? ' rsel' : ''}${pcls}" data-rid="${esc(r.id)}">`;
    // over cards a line is pale already; the dimming for "not related to the selection" must not hide it there
    const opIn = sel && !touch ? 0.75 : op;
    h += line(opIn * al * ali);
    h += `<path data-ref="${esc(r.id)}" class="rhit" data-rid="${esc(r.id)}" d="${g.d}" fill="none" stroke="transparent" stroke-width="16" data-tip="${esc(excerpt(r.id))}"></path></g>`;
    const pr = pillRect.get(r.id);
    if (!pr) continue;
    if (prop && prop.keys.length && me) pills += ['No:x:Ablehnen', 'Yes:check:Übernehmen'].map((b, i) => {
      const [act, icon, t] = b.split(':');
      return `<g class="prop-act" role="button" data-act="prop${act}" data-pid="${esc(prop.pid)}" data-keys="${esc(prop.keys.join(' '))}" transform="translate(${pr.x + pr.w + 4 + i * 25} ${pr.y})"><title>${t}${prop.tip ? ': ' + esc(prop.tip) : ''}</title><rect width="${pr.h}" height="${pr.h}" rx="${pr.h / 2}"/><g transform="translate(${pr.h / 2 - 7} ${pr.h / 2 - 7}) scale(.58)"><path d="${P[icon]}"/></g></g>`;
    }).join('');
    const lab = r.label ? esc(r.label.length > 34 ? r.label.slice(0, 33) + '…' : r.label) : '';
    if (isSel && (pillOpen === r.id || refEdit === r.id)) continue;
    const overCard = once('card boxes', () => [...world.querySelectorAll('#flow .it')].map(wrect)).some(q => {
      return g.mx > q.x && g.mx < q.x + q.w && g.my > q.y && g.my < q.y + q.h;
    });
    pills +=
      `<g class="pill${isSel ? ' psel' : ''}${pcls}" data-rid="${esc(r.id)}" data-ref="${esc(r.id)}" opacity="${Math.max(0.25, op * al * (overCard ? Math.max(ali, 0.5) : 1))}"><rect x="${pr.x}" y="${pr.y}" width="${pr.w}" height="${pr.h}" rx="9" style="fill:color-mix(in srgb,color-mix(in srgb,${col} 13%,var(--card)) 88%,transparent);stroke:color-mix(in srgb,${col} 50%,transparent)" stroke-width="1"/>` +
      `<g transform="translate(${pr.x + 5} ${pr.y + 5}) scale(.58)" style="color:color-mix(in srgb,${col} 50%,var(--mute))" class="pgrip"><path d="${P.grip}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></g>` +
      (lab
        ? `<text x="${pr.x + 20}" y="${pr.y + 16}" font-size="12" font-weight="500" style="fill:color-mix(in srgb,${col} 55%,var(--ink))">${lab}</text>`
        : '') +
      '</g>';
  }
  h += pills;
  {
    const g = sel && geo.get(sel),
      r = sel && items.get(sel);
    if (me && g && r && r.type === 'ref' && refEdit === sel) {
      const ra = anchorRect(r.src.id, new Set()),
        rb = anchorRect(r.dst.id, new Set());
      const bz = (bzTmp && bzTmp.id === sel ? bzTmp.bz : null) || bzOf(r) || (ra && rb ? bzFrom(g, ra, rb) : null),
        G = bz && ra && rb ? bzRoute(bz, ra, rb) : null;
      if (G) {
        const A = G.bzA,
          q = x => `${x.x},${x.y}`,
          D = 'data-ref="' + esc(sel) + '"';
        let lines = '',
          hs = '';
        const far = (p, c, m = 26) => {
          const dx = c.x - p.x,
            dy = c.y - p.y,
            L = Math.hypot(dx, dy);
          return L >= m || !L ? c : { x: p.x + (dx / L) * m, y: p.y + (dy / L) * m };
        };
        A.forEach((n0, k) => {
          const n = { ...n0 };
          if (n.i) n.i = far(n.p, n.i);
          if (n.o) n.o = far(n.p, n.o);
          if (n.i) {
            lines += `M${q(n.p)} L${q(n.i)} `;
            hs += `<g class="vh te" data-bh="i${k}" ${D}><circle class="hit" cx="${n.i.x}" cy="${n.i.y}" r="12"/><rect x="${n.i.x - 4.5}" y="${n.i.y - 4.5}" width="9" height="9" rx="1.5" transform="rotate(45 ${q(n.i)})"/></g>`;
          }
          if (n.o) {
            lines += `M${q(n.p)} L${q(n.o)} `;
            hs += `<g class="vh te" data-bh="o${k}" ${D}><circle class="hit" cx="${n.o.x}" cy="${n.o.y}" r="12"/><rect x="${n.o.x - 4.5}" y="${n.o.y - 4.5}" width="9" height="9" rx="1.5" transform="rotate(45 ${q(n.o)})"/></g>`;
          }
          {
            let cx = n.p.x,
              cy = n.p.y,
              rr = k === 0 ? 4.5 : 6,
              cl = '';
            if (k === A.length - 1) {
              const pi = n.i || A[k - 1].o || A[k - 1].p,
                dx = n.p.x - pi.x,
                dy = n.p.y - pi.y,
                L = Math.hypot(dx, dy) || 1;
              cx -= (dx / L) * 8;
              cy -= (dy / L) * 8;
              rr = 2.6;
              cl = ' tip';
            }
            hs += `<g class="vh${k === 0 || k === A.length - 1 ? ' end' : ''}${cl}" data-bh="p${k}" ${D}${k > 0 && k < A.length - 1 ? ' data-tip="Doppelklick: Stützpunkt entfernen"' : ''}><circle class="hit" cx="${cx}" cy="${cy}" r="13"/><circle cx="${cx}" cy="${cy}" r="${rr}"/></g>`;
          }
          if (k < A.length - 1) {
            const B = A[k + 1],
              m = {
                x: 0.125 * n.p.x + 0.375 * n.o.x + 0.375 * B.i.x + 0.125 * B.p.x,
                y: 0.125 * n.p.y + 0.375 * n.o.y + 0.375 * B.i.y + 0.125 * B.p.y
              };
            hs += `<g class="vh add" data-bh="+${k}" ${D}><circle class="hit" cx="${m.x}" cy="${m.y}" r="12"/><circle cx="${m.x}" cy="${m.y}" r="6.5"/><path d="M${m.x - 3},${m.y}h6M${m.x},${m.y - 3}v6"/></g>`;
          }
        });
        h += `<path class="vhl" d="${lines}"/>` + hs;
      }
    }
  }
  const hh = h.length;
  let t2 = '';
  if (tmp) {
    const a = anchorRect(tmp.from, new Set()),
      fi = items.get(tmp.from);
    if (a) {
      let cx = a.x + a.w / 2,
        cy = a.y + a.h / 2,
        rad = 0;
      const hb = $('#hldot');
      if (hb) {
        const r0 = wrect(hb);
        cx = r0.x + r0.w / 2;
        cy = r0.y + r0.h / 2;
        rad = r0.w / 2;
      } else if (fi && fi.type === 'card') cx = a.x + a.w;
      const L = Math.hypot(tmp.x - cx, tmp.y - cy) || 1,
        sx = cx + ((tmp.x - cx) / L) * rad,
        sy = cy + ((tmp.y - cy) / L) * rad;
      h += `<path d="M${sx},${sy} L${tmp.x},${tmp.y}" stroke="var(--acc)" stroke-width="2" stroke-dasharray="5 4" fill="none"/>${hb ? '' : `<circle cx="${sx}" cy="${sy}" r="4" fill="var(--acc)"/>`}`;
    }
    if (tmp.rail) {
      h += `<circle cx="84" cy="${tmp.rail.y}" r="8" fill="var(--acc)" opacity=".9"/><text x="70" y="${tmp.rail.y + 4}" text-anchor="end" font-size="${(12 / view.s).toFixed(1)}" font-weight="600" fill="var(--acc)">~${hm(new Date(tmp.rail.ts))}</text>`;
    }
  }
  t2 = h.slice(hh);
  h = h.slice(0, hh);
  $('#tmpl').innerHTML = t2;
  // hit areas live below the cards: over a card, clicks belong to the card
  {
    const hits = [];
    h = h.replace(/<path data-ref="[^"]*" class="rhit"[^>]*><\/path>/g, m => {
      hits.push(m);
      return '';
    });
    $('#lhit').innerHTML = hits.join('');
  }
  $('#lunder').innerHTML = under;
  $('#lines').innerHTML = h;
}
function refPopHTML() {
  const r = items.get(sel);
  if (!r || r.type !== 'ref' || pillOpen !== sel) return '';
  const g = geo.get(sel);
  if (!g) return '';
  const ro = me ? '' : ' readonly';
  const rc = refColor(r);
  const al = r.al != null ? num(r.al) : 1,
    ali = r.ali != null ? num(r.ali) : 0.4;
  return `<div class="refpop fl${r.label ? '' : ' nolab'}" style="left:${(g.px ?? g.mx - 12) - 4}px;top:${(g.py ?? g.my - 12) - 6}px;--rc:${rc}"><div class="ih">${me ? `<span class="grip rgrip" data-ref="${esc(sel)}" data-tip="Ziehen: Pille entlang der Referenz verschieben">${ic('grip')}</span>` : ''}<span class="ab rab" style="--rk:${rc}">${icN('ref')}</span><input class="ttl-in" data-key="rl" data-pf="label" value="${esc(r.label)}" placeholder="" aria-label="Beschriftung"${ro}><span class="bd">${me ? `<span class="swg">${[0, 1, 2, 3, 4, 5].map(c => `<button class="sw sm${num(r.c) === c ? ' on' : ''}" style="--hc:${c ? HC[c % HC.length] : entColor(r.src && r.src.id)}" data-act="rcol" data-c="${c}" aria-label="Farbe ${c + 1}"></button>`).join('')}</span>` + btn('redit', 'bez', 'Verlauf bearbeiten') + (custom(r) || bzOf(r) || r.pt != null ? btn('vreset', 'revert', 'Verlauf zurücksetzen') : '') + btn('del', 'trash', 'Löschen (Entf)') : ''}</span></div>${(() => {
    const li = (o, dir) => {
      const oi = items.get(o) || {},
        sym = oi.type === 'hl' ? ic('hl') : oi.type === 'card' ? ic(artIcon(oi)) : '';
      return `<li style="--rc:${rc}"><button class="rl" data-act="go" data-id="${esc(o || '')}" data-tip="${dir === 'out' ? 'Zum Ziel' : 'Zum Ursprung'}">${ic(dir === 'out' ? 'rout' : 'rin')}<span class="x">${esc(excerpt(o))}</span></button></li>`;
    };
    return `<ul class="pl refl">${li(r.src && r.src.id, 'in')}${li(r.dst && r.dst.id, 'out')}</ul>`;
  })()}</div>`;
}
function renderCursors() {
  $('#curs').innerHTML = peers
    .filter(
      p =>
        !p.sameTab &&
        p.presence &&
        p.presence.b === cur &&
        typeof p.presence.x === 'number' &&
        typeof p.presence.y === 'number'
    )
    .map(p => {
      const c = editorColor(p);
      return `<div class="cur" style="left:${p.presence.x}px;top:${p.presence.y}px;transform:scale(${1 / view.s});--pc:${c}"><svg width="18" height="18" viewBox="0 0 24 24"><path d="M4 2l16 9-7 2-3 7z" fill="${c}" stroke="#fff" stroke-width="1.5"/></svg><span>${esc(editorName(p))}</span></div>`;
    })
    .join('');
}

