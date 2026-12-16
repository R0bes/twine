/* ================= view ================= */
/* How far the board can be moved. Its starting position, with the header in place, is the top end. To the left
   and right the content stays on the screen (or, if it is wider, covers it), and at the bottom it stops once the
   last card is a little above the lower edge. */
function clampView() {
  const head = $('#head'),
    top = parseFloat(head.style.top),
    cl = document.body.classList;
  if (isNaN(top) || cl.contains('entering') || cl.contains('leaving')) return;
  const maxY = 80 - top * view.s,
    b = contentBox();
  if (!b) return void (view.y = Math.min(view.y, maxY));
  view.y = clamp(view.y, Math.min(maxY, vp.clientHeight - 140 - b.y1 * view.s), maxY);
  const h = wrect(head),
    m = 24,
    a = m - Math.min(b.x0, h.x) * view.s,
    z = vp.clientWidth - m - b.x1 * view.s,
    home = headHome().left - h.x * view.s;
  view.x = clamp(view.x, Math.min(a, z, home), Math.max(a, z, home));
}
function apply() {
  clampView();
  world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.s})`;
  const g = 24 * view.s;
  vp.style.backgroundSize = `${g}px ${g}px`;
  vp.style.backgroundPosition = `${view.x}px ${view.y}px`;
  $('#zl').textContent = Math.round(view.s * 100) + '%';
  renderCursors();
  relayoutSoon();
  drawMiniSoon();
  clearTimeout(apply.t);
  apply.t = setTimeout(() => {
    if (cur) lsS('tw-v2-' + cur, JSON.stringify(view));
  }, 400);
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function zoomAt(cx, cy, f) {
  const r = vp.getBoundingClientRect(),
    px = cx - r.left,
    py = cy - r.top,
    ns = clamp(view.s * f, 0.2, 3);
  view.x = px - ((px - view.x) * ns) / view.s;
  view.y = py - ((py - view.y) * ns) / view.s;
  view.s = ns;
  apply();
}
function toWorld(cx, cy) {
  const r = vp.getBoundingClientRect();
  return { x: (cx - r.left - view.x) / view.s, y: (cy - r.top - view.y) / view.s };
}
/* minimap: schematic overview, click or drag to move there */
let miniBox = null,
  miniK = 1,
  showMini = lsG('tw-mini') !== '0';
// the app name sits on the background, a bit above the board
function placeBrand() {
  const b = contentBox();
  // centred over the board (screen centre in the default view), with some air above the first card
  // the logo keeps its place whatever the title says
  const head = $('#head');
  head.style.left =
    (innerWidth < 640 ? FX + FW / 2 - head.offsetWidth / 2 : Math.min(FX + FW / 2, innerWidth / 2 - 70) - 370) + 'px';
  $('#head').style.top = Math.min(b ? b.y0 : FY, FY) - 160 + 'px';
}
function drawMini() {
  placeBrand();
  const cv = $('#minic');
  $('#minib') && $('#minib').classList.toggle('on', showMini);
  if (!cv || !cur || innerWidth < 700 || !showMini) {
    if (cv) cv.parentElement.hidden = true;
    return;
  }
  cv.parentElement.hidden = false;
  const b = contentBox();
  if (!b) {
    return;
  }
  const x0 = 40,
    x1 = Math.max(FX + FW + 30, b.x1),
    br = wrect($('#head')),
    y0 = Math.min(b.y0, br.y) - 10,
    y1 = b.y1 + 10;
  const tb = document.querySelector('#ctlw'),
    lim = Math.max(90, innerHeight - 28 - (tb ? tb.getBoundingClientRect().bottom : 220) - 16);
  const dpr = devicePixelRatio || 1,
    W = 78,
    H = Math.round(clamp((W * (y1 - y0)) / (x1 - x0), 90, Math.min(340, lim)));
  if (cv.width !== W * dpr || cv.height !== H * dpr) {
    cv.width = W * dpr;
    cv.height = H * dpr;
    cv.style.width = W + 'px';
    cv.style.height = H + 'px';
  }
  // stretch vertically when the board is tall: a schematic, not a scale drawing
  const kx = (W - 6) / (x1 - x0),
    ky = Math.min(kx * 1.6, (H - 6) / (y1 - y0)),
    ox = 3 - x0 * kx,
    oy = (H - (y1 - y0) * ky) / 2 - y0 * ky;
  miniBox = { k: kx, kx, ky, ox, oy, W, H };
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  // canvas cannot parse light-dark(), so let the browser resolve the theme colours first
  const tok = n => {
    cv.style.color = `var(--${n})`;
    return getComputedStyle(cv).color;
  };
  const mute = tok('mute'),
    ink = tok('ink'),
    line = tok('line'),
    acc = tok('acc');
  const X = x => ox + x * kx,
    Y = y => oy + y * ky;
  const rr = (x, y, w, h, r) => {
    c.beginPath();
    c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h);
  };
  const nowEl = world.querySelector('#flow .now'),
    nowR = nowEl ? wrect(nowEl) : null;
  // timeline
  c.globalAlpha = 1;
  c.fillStyle = mute;
  c.fillRect(X(83) - 0.4, Y(b.y0), 2, Math.max(0, (nowR ? Y(nowR.y + nowR.h / 2) : Y(b.y1)) - Y(b.y0)));
  // sections first and strongest
  world.querySelectorAll('.secw').forEach(el => {
    const it = items.get(el.dataset.sec),
      r = wrect(el),
      col = it && colorOf(it);
    c.globalAlpha = col ? 0.85 : 0.55;
    c.fillStyle = col || line;
    rr(X(r.x), Y(r.y), r.w * kx, Math.max(2, r.h * ky), 3);
    c.fill();
  });
  // days: a hairline and a tiny label where a new day begins
  c.font = '600 7.5px system-ui,sans-serif';
  c.textBaseline = 'bottom';
  $('#rail')
    .querySelectorAll('.dchip')
    .forEach(el => {
      const r = wrect(el),
        y = Y(r.y + r.h / 2);
      c.globalAlpha = 0.5;
      c.fillStyle = ink;
      c.fillRect(X(56), Math.round(y) - 0.5, X(FX + 90) - X(56), 1);
    });
  // cards: slim, secondary
  world.querySelectorAll('#flow .it').forEach(el => {
    const it = items.get(el.dataset.id);
    if (!it) return;
    const r = wrect(el);
    if (it.role === 'abschnitt') return;
    if (it.role === 'zeitpunkt') {
      c.globalAlpha = 0.45;
      c.fillStyle = ink;
      c.fillRect(X(78), Y(r.y + 14) - 1, (FX + FW - 78) * kx, 1.3);
      return;
    }
    c.globalAlpha = el.dataset.id === sel ? 0.8 : 0.26;
    c.fillStyle = pc(ab(it.by));
    rr(X(r.x + 16), Y(r.y) + 0.8, Math.max(2, (r.w - 32) * kx), Math.max(1.4, r.h * ky - 1.2), 1.5);
    c.fill();
  });
  // references
  c.save();
  c.setTransform(dpr * kx, 0, 0, dpr * ky, dpr * ox, dpr * oy);
  c.lineWidth = 1.1 / kx;
  c.globalAlpha = 0.6;
  for (const [rid, g] of geo) {
    const r = items.get(rid);
    if (!g || !r) continue;
    c.strokeStyle = r.kind === 'ans' ? mute : refColor(r);
    try {
      c.stroke(new Path2D(g.d));
    } catch (x) {}
  }
  c.restore();
  // app name: logo and a bar for the word
  {
    const h = clamp(br.h * ky, 6, 11),
      k = h / 32,
      x = X(br.x + br.w / 2) - h,
      y = Y(br.y + br.h / 2) - h / 2;
    c.save();
    c.globalAlpha = 0.55;
    c.translate(x, y);
    c.scale(k, k);
    c.lineWidth = 4;
    c.lineCap = 'round';
    c.strokeStyle = '#7048e8';
    c.stroke(new Path2D('M4 26C12 26 20 6 28 6'));
    c.strokeStyle = '#1c7ed6';
    c.stroke(new Path2D('M4 6C12 6 20 26 28 26'));
    c.fillStyle = acc;
    c.beginPath();
    c.roundRect(36, 11, 32, 10, 5);
    c.fill();
    c.restore();
  }
  // now
  if (nowR) {
    c.globalAlpha = 1;
    c.fillStyle = acc;
    c.beginPath();
    c.arc(X(84), Y(nowR.y + nowR.h / 2), 2.4, 0, 7);
    c.fill();
  }
  // viewport
  c.globalAlpha = 0.7;
  c.strokeStyle = ink;
  c.lineWidth = 1.2;
  const vx = -view.x / view.s,
    vy = -view.y / view.s,
    vw = vp.clientWidth / view.s,
    vh = vp.clientHeight / view.s;
  const L = Math.max(1, X(vx)),
    T = Math.max(1, Y(vy)),
    Rr = Math.min(W - 1, X(vx + vw)),
    B = Math.min(H - 1, Y(vy + vh));
  if (Rr > L && B > T) {
    rr(L, T, Rr - L, B - T, 3);
    c.stroke();
  }
  c.globalAlpha = 1;
}
let miniRq = 0;
const drawMiniSoon = () => {
  cancelAnimationFrame(miniRq);
  miniRq = requestAnimationFrame(drawMini);
};
(() => {
  const cv = $('#minic');
  let dragging = false;
  const go = e => {
    if (!miniBox) return;
    const r0 = cv.getBoundingClientRect(),
      wx = (e.clientX - r0.left - miniBox.ox) / miniBox.kx,
      wy = (e.clientY - r0.top - miniBox.oy) / miniBox.ky;
    view.x = vp.clientWidth / 2 - wx * view.s;
    view.y = vp.clientHeight / 2 - wy * view.s;
    apply();
  };
  cv.addEventListener('pointerdown', e => {
    dragging = true;
    try {
      cv.setPointerCapture(e.pointerId);
    } catch (x) {}
    go(e);
  });
  cv.addEventListener('pointermove', e => {
    if (dragging) go(e);
  });
  cv.addEventListener('pointerup', () => {
    dragging = false;
  });
})();
let animT = 0;
function animateTo(nv, ms = 280) {
  cancelAnimationFrame(animT);
  const ov = { ...view },
    t0 = performance.now(),
    red = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (red) {
    view = nv;
    apply();
    return;
  }
  const step = t => {
    const k = Math.min(1, (t - t0) / ms),
      e = 1 - Math.pow(1 - k, 3);
    view = { x: ov.x + (nv.x - ov.x) * e, y: ov.y + (nv.y - ov.y) * e, s: ov.s + (nv.s - ov.s) * e };
    apply();
    if (k < 1) animT = requestAnimationFrame(step);
  };
  animT = requestAnimationFrame(step);
}
function contentBox() {
  const els = [...world.querySelectorAll('#flow,.it.free,#cmts .cb,#rail .dchip')];
  if (!els.length) return null;
  let x0 = 1e9,
    y0 = 1e9,
    x1 = -1e9,
    y1 = -1e9;
  els.forEach(el => {
    const r = wrect(el);
    if (!r.w && !r.h) return;
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  });
  for (const g of geo.values())
    if (g) {
      x1 = Math.max(x1, g.mx + 40);
    }
  return { x0: Math.min(x0, 0), y0, x1, y1 };
}
/* "Alles zeigen": whole board if it stays readable, otherwise full width from the top; a second press returns */
let fitPrev = null;
function fit() {
  const b = contentBox();
  if (!b) return;
  if (fitPrev && Math.abs(view.s - fitPrev.fitS) < 0.001 && Math.abs(view.x - fitPrev.fitX) < 1) {
    const pv = fitPrev.prev;
    fitPrev = null;
    animateTo(pv);
    return;
  }
  const W = vp.clientWidth,
    H = vp.clientHeight,
    top = 64,
    bottom = 70,
    side = 24;
  const sw = (W - 2 * side) / (b.x1 - b.x0),
    sh = (H - top - bottom) / (b.y1 - b.y0);
  let s0 = Math.min(sw, sh, 1.2);
  const tall = s0 < 0.45;
  if (tall) s0 = clamp(sw, 0.45, 1.2);
  const x = side - b.x0 * s0 + Math.max(0, (W - 2 * side - (b.x1 - b.x0) * s0) / 2),
    y = tall ? top - b.y0 * s0 : top + Math.max(0, (H - top - bottom - (b.y1 - b.y0) * s0) / 2) - b.y0 * s0;
  fitPrev = { prev: { ...view }, fitS: s0, fitX: x };
  animateTo({ s: s0, x, y });
}
function fitWidthWhenReady(id, tries = 20) {
  setTimeout(() => {
    if (cur !== id) return;
    const b = items.size && contentBox();
    if (!b) return void (tries && fitWidthWhenReady(id, tries - 1));
    const s = clamp((vp.clientWidth - 16) / (b.x1 - b.x0), 0.3, 1);
    view = { s, x: 8 - b.x0 * s, y: 64 - b.y0 * s };
    apply();
  }, 300);
}
function ensureVisible(id) {
  const a = anchorRect(id, new Set());
  if (!a) return;
  const W = vp.clientWidth,
    H = vp.clientHeight,
    y1 = a.y * view.s + view.y,
    y2 = (a.y + a.h) * view.s + view.y;
  if (y1 < 70 || y2 > H - 60) animateTo({ ...view, y: H / 2 - (a.y + a.h / 2) * view.s }, 220);
}
function center(id) {
  const a = anchorRect(id, new Set());
  if (!a) return;
  const W = vp.clientWidth,
    H = vp.clientHeight;
  view.x = W / 2 - (a.x + a.w / 2) * view.s;
  view.y = H / 2 - (a.y + a.h / 2) * view.s;
  apply();
}
