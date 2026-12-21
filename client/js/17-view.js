/* ================= view ================= */
/* How far the board can be moved. At the top it stops just below the header bar. To the left and right the content
   stays on the screen (or, if it is wider, covers it), and at the bottom it stops once the last card is a little
   above the lower edge. */
const BAR = 52;
const RAIL_X = 84;
let miniInset = 0;
const homeX = () => miniInset + 8;
const referenceGutter = () => vp.clientWidth >= 800 && metaShown()
  ? 294 : clamp(vp.clientWidth * 0.1, 28, 148);
function sizeBoard() {
  const inset = showMini ? parseFloat(getComputedStyle($('#sbar')).width) || 0 : 0;
  // Keep the side used by references and notes available at the normal zoom.
  FW = clamp(vp.clientWidth - inset - FX - referenceGutter() - 16, 160, 1440);
  $('#flow').style.setProperty('--flow-width', FW + 'px');
  $('#flow').classList.toggle('narrow', FW < 430);
  view.x += inset - miniInset;
  miniInset = inset;
}
function clampView() {
  const b = contentBox();
  const maxY = BAR + 18 - (b ? b.y0 : 0) * view.s;
  if (!b) return void (view.y = Math.min(view.y, maxY));
  view.y = clamp(view.y, Math.min(maxY, vp.clientHeight - 140 - b.y1 * view.s), maxY);
  const m = 24,
    a = miniInset + m - b.x0 * view.s,
    z = vp.clientWidth - m - b.x1 * view.s,
    home = homeX();
  // beside an open panel the content may move further, or a part of it could never be seen
  const beside = stage().x1 - m - b.x1 * view.s;
  view.x = clamp(view.x, Math.min(a, z, home, beside), Math.max(a, z, home));
}
/* Panning only moves the canvas: everything on it is placed in canvas coordinates. Only a new scale needs a new
   layout (labels and lines keep their size on screen), and that waits until the zooming pauses. */
function apply() {
  clampView();
  // its own layer while it moves; afterwards it is drawn sharp again
  world.style.willChange = 'transform';
  clearTimeout(apply.still);
  apply.still = setTimeout(() => (world.style.willChange = ''), 250);
  world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.s})`;
  const g = 24 * view.s;
  vp.style.backgroundSize = `${g}px ${g}px`;
  vp.style.backgroundPosition = `${view.x}px ${view.y}px`;
  $('#zl').textContent = Math.round(view.s * 100) + '%';
  if (apply.s !== view.s) {
    apply.s = view.s;
    renderCursors();
    clearTimeout(apply.zoom);
    apply.zoom = setTimeout(relayoutSoon, 120);
  }
  placeThumb();
  clearTimeout(apply.t);
  apply.t = setTimeout(() => {
    if (cur) lsS('tw-v2-' + cur, JSON.stringify({ ...view, widthLayout: true }));
  }, 400);
}
/* Whoever looks at the input card keeps it in place while the board changes: call this before a change and the
   returned function after it. The upper edge stays put; a card that was fully in view and grows stays fully in view.
   Somebody reading further up is left alone. */
function holdInput() {
  const card = () => (cur && !down && !drag ? $('#now-card')?.getBoundingClientRect() : null);
  const before = card(), bottom = vp.getBoundingClientRect().bottom;
  if (!before?.height || Math.min(before.bottom, bottom) - Math.max(before.top, BAR) < Math.min(before.height, 60)) return () => {};
  return () => {
    const after = card();
    if (!after?.height) return;
    let by = after.top - before.top;
    if (before.bottom <= bottom) by += clamp(after.bottom - by - bottom + 12, 0, Math.max(0, before.top - BAR - 12));
    // a card that shrank may now end above where the board can be scrolled to: settle at once, not with the next change
    if (Math.abs(by) < 0.5 && after.height >= before.height) return;
    view.y -= by;
    apply();
  };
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
/* Scrollbar: the timeline of the whole board, squeezed to the height of the screen. Click or drag to move there. */
let barGeo = null,
  showMini = lsG('tw-mini') !== '0';
function placeThumb() {
  if (!barGeo) return;
  const th = $('#sthumb'), bar = $('#sbar'), bridge = $('#sbridge');
  const { k, y0, H } = barGeo;
  const h = Math.min(H, (vp.clientHeight - BAR) / view.s * k);
  const y = clamp(((BAR - view.y) / view.s - y0) * k, 0, H - h);
  th.style.height = h + 'px';
  th.style.transform = `translateY(${y}px)`;
  const rect = bar.getBoundingClientRect();
  const width = view.x + RAIL_X * view.s - rect.right;
  bridge.hidden = width <= 0;
  if (!bridge.hidden) {
    bridge.style.left = rect.right + 'px';
    bridge.style.width = width + 'px';
    bridge.style.clipPath = `polygon(0 ${y}px, 100% 0, 100% 100%, 0 ${y + h}px)`;
  }
}
function drawMini() {
  const bar = $('#sbar'),
    cv = $('#minic');
  $('#minib') && $('#minib').classList.toggle('on', showMini);
  const b = cur && showMini ? contentBox() : null;
  bar.hidden = !b;
  if (!b) {
    $('#sbridge').hidden = true;
    return void (barGeo = null);
  }
  const W = bar.clientWidth,
    H = bar.clientHeight,
    dpr = devicePixelRatio || 1,
    y0 = b.y0 - 18 / view.s,
    y1 = Math.max(b.y1 + 140 / view.s, y0 + (vp.clientHeight - BAR) / view.s),
    k = H / (y1 - y0),
    narrow = W < 40,
    X = narrow ? 7 : 40;
  barGeo = { y0, k, H };
  if (cv.width !== W * dpr || cv.height !== H * dpr) {
    cv.width = W * dpr;
    cv.height = H * dpr;
  }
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
    card = tok('card'),
    acc = tok('acc');
  const Y = y => (y - y0) * k;
  const nowEl = world.querySelector('#flow .now'),
    nowR = nowEl ? wrect(nowEl) : null;
  const marks = [];
  world.querySelectorAll('.secw').forEach(el => {
    const it = items.get(el.dataset.sec),
      r = wrect(el),
      col = it && colorOf(it);
    c.globalAlpha = col ? 0.9 : 0.6;
    c.fillStyle = col || line;
    c.fillRect(X - 5, Y(r.y), W - X + 2, Math.max(2, r.h * k - 1));
  });
  c.globalAlpha = 1;
  c.fillStyle = mute;
  c.fillRect(X - 0.75, 0, 1.5, nowR ? Y(nowR.y + nowR.h / 2) : H);
  world.querySelectorAll('#flow .it, #flow .tc-content').forEach(el => {
    if (el.classList.contains('tc-content')) {
      const r = wrect(el);
      c.globalAlpha = 0.8;
      c.fillStyle = mute;
      c.fillRect(X + 3, Y(r.y) + 0.5, Math.max(4, W - X - 7), Math.max(1, r.h * k - 1));
      return;
    }
    const it = items.get(el.dataset.id);
    if (!it) return;
    const r = wrect(el),
      t = times.get(el.dataset.id);
    if (it.role === 'abschnitt' || it.role === 'zeitpunkt') {
      const y = Y(r.y + 14);
      marks.push({ y, t, pri: 2, name: it.title || it.text });
      c.globalAlpha = 1;
      c.fillStyle = card;
      c.strokeStyle = mute;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(X, y, 3, 0, 7);
      c.fill();
      c.stroke();
      return;
    }
    if (t) marks.push({ y: Y(r.y + r.h / 2), t, pri: 1 });
    c.globalAlpha = el.dataset.id === sel ? 1 : 0.5;
    c.fillStyle = pc(ab(it.by));
    c.fillRect(X + 3, Y(r.y) + 0.5, Math.max(4, W - X - 7), Math.max(1, r.h * k - 1));
  });
  // times next to the line. Cards sit where they are on the board; round times are placed between them.
  if (!narrow) {
    const timed = marks.filter(m => m.t).sort((a, z) => a.y - z.y),
      PAUSE = 20 * 6e4;
    let spoken = 0;
    for (let i = 1; i < timed.length; i++) {
      const d = timed[i].t.ts - timed[i - 1].t.ts;
      if (d > 0 && d < PAUSE) spoken += d;
    }
    // about one label every 40 pixels
    const step = 6e4 * ([1, 2, 5, 10, 15, 30, 60].find(x => x * 6e4 >= (spoken * 40) / H) || 120);
    const labels = [];
    let day = null;
    timed.forEach((m, i) => {
      const d = dayStart(m.t.ts),
        prev = timed[i - 1];
      if (day !== d) labels.push({ y: m.y, text: dayShort(new Date(m.t.ts)), pri: 4 });
      day = d;
      if (!prev || m.t.ts - prev.t.ts >= PAUSE)
        return void labels.push({ y: m.y + 11, text: hm(new Date(m.t.ts)), pri: 3 });
      if (m.t.ts <= prev.t.ts) return;
      for (let t = Math.ceil(prev.t.ts / step) * step; t < m.t.ts; t += step) {
        const y = prev.y + ((t - prev.t.ts) / (m.t.ts - prev.t.ts)) * (m.y - prev.y);
        labels.push({ y, text: hm(new Date(t)), pri: 1 });
      }
    });
    // sections and time points without a time go by their name
    for (const m of marks)
      if (!m.t && m.name) labels.push({ y: m.y, text: m.name.length > 9 ? m.name.slice(0, 8) + '…' : m.name, pri: 2 });
    c.globalAlpha = 1;
    c.font = '600 9.5px system-ui,sans-serif';
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    const used = [];
    for (const l of labels.sort((a, z) => z.pri - a.pri)) {
      const y = clamp(l.y, 6, H - 6);
      if (used.some(u => Math.abs(u - y) < 12)) continue;
      used.push(y);
      c.fillStyle = l.pri > 2 ? ink : mute;
      c.fillText(l.text, X - 7, y, X - 9);
      c.fillRect(X - 4, y - 0.5, 4, 1);
    }
  }
  if (nowR) {
    c.globalAlpha = 1;
    c.fillStyle = acc;
    c.beginPath();
    c.arc(X, clamp(Y(nowR.y + nowR.h / 2), 3, H - 3), 3.2, 0, 7);
    c.fill();
  }
  placeThumb();
}
(() => {
  const bar = $('#sbar');
  let grab = null;
  const go = e => {
    if (!barGeo) return;
    const wy = (e.clientY - bar.getBoundingClientRect().top) / barGeo.k + barGeo.y0;
    view.y = BAR + grab - wy * view.s;
    apply();
  };
  bar.addEventListener('pointerdown', e => {
    if (!barGeo) return;
    const thumb = $('#sthumb').getBoundingClientRect();
    grab = e.clientY >= thumb.top && e.clientY <= thumb.bottom
      ? (e.clientY - thumb.top) / barGeo.k * view.s
      : (vp.clientHeight - BAR) / 2;
    try {
      bar.setPointerCapture(e.pointerId);
    } catch (x) {}
    go(e);
  });
  bar.addEventListener('pointermove', e => {
    if (grab !== null) go(e);
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) bar.addEventListener(t, () => (grab = null));
  bar.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      view.y -= e.deltaY;
      apply();
    },
    { passive: false }
  );
})();
document.fonts && document.fonts.ready.then(() => relayoutSoon());
// a menu opens under its button, or above it if the button sits at the bottom of the screen
function placePop(btn) {
  const pop = $('#pop'),
    r = btn.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left)) + 'px';
  pop.style.top = (r.top > innerHeight / 2 ? Math.max(8, r.top - pop.offsetHeight - 8) : r.bottom + 8) + 'px';
}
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
  const W = vp.clientWidth - miniInset,
    H = vp.clientHeight,
    top = 64,
    bottom = 70,
    side = 24;
  const sw = (W - 2 * side) / (b.x1 - b.x0),
    sh = (H - top - bottom) / (b.y1 - b.y0);
  let s0 = Math.min(sw, sh, 1.2);
  const tall = s0 < 0.45;
  if (tall) s0 = clamp(sw, 0.45, 1.2);
  const x = miniInset + side - b.x0 * s0 + Math.max(0, (W - 2 * side - (b.x1 - b.x0) * s0) / 2),
    y = tall ? top - b.y0 * s0 : top + Math.max(0, (H - top - bottom - (b.y1 - b.y0) * s0) / 2) - b.y0 * s0;
  fitPrev = { prev: { ...view }, fitS: s0, fitX: x };
  animateTo({ s: s0, x, y });
}
function fitWidthWhenReady(id, tries = 20) {
  setTimeout(() => {
    if (cur !== id) return;
    const b = items.size && contentBox();
    if (!b) return void (tries && fitWidthWhenReady(id, tries - 1));
    const s = clamp((vp.clientWidth - miniInset - 16) / (b.x1 - b.x0), 0.3, 1);
    view = { s, x: miniInset + 8 - b.x0 * s, y: 64 - b.y0 * s };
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

