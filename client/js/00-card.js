/* The visiting card. It is one element for its whole life and only changes shape:

     center  the full card in the middle of the start page, one row
     pill    top right on the start page: dot and name
     stack   top right on a board: the other person's dot above yours, the colour segments as its outline
     corner  the full card opened on a board: the other person's row above yours

   layout(state) describes a shape as plain numbers, go(state) interpolates between two of them. */
const TwineCard = (() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const FONT = 'Figtree, system-ui, sans-serif';
  const W = 300,
    PAD = { x: 20, top: 14, bottom: 20 },
    EDGE = 10;
  const measurer = document.createElement('canvas').getContext('2d');
  const textWidth = (text, size) => {
    measurer.font = `600 ${size}px ${FONT}`;
    return measurer.measureText(text || 'Name').width;
  };
  const initial = n => ([...(n || '').trim()][0] || '').toUpperCase();
  const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const lerp = (a, b, t) => {
    if (typeof a === 'number') return a + (b - a) * t;
    const o = {};
    for (const k in a) o[k] = lerp(a[k], b[k], t);
    return o;
  };
  // runs frame(0…1); finishes by timer as well, because background tabs get no animation frames
  const tween = (ms, frame) =>
    new Promise(done => {
      if (still.matches || !ms) return (frame(1), done());
      const t0 = performance.now();
      let over = false;
      const finish = () => {
        if (over) return;
        over = true;
        frame(1);
        done();
      };
      const step = () => {
        if (over) return;
        const t = (performance.now() - t0) / ms;
        if (t >= 1) return finish();
        frame(Math.max(0, t));
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      setTimeout(finish, ms + 120);
    });

  // point at `deg` on a circle
  const onCircle = (cx, cy, r, deg) => [
    cx + r * Math.cos((deg * Math.PI) / 180),
    cy + r * Math.sin((deg * Math.PI) / 180)
  ];
  // point at fraction u of the way around a rounded rectangle, clockwise from the middle of its bottom edge
  function onRect(w, h, rad, inset, u) {
    const x0 = inset,
      y0 = inset,
      x1 = w - inset,
      y1 = h - inset,
      r = Math.max(0, Math.min(rad - inset, (x1 - x0) / 2, (y1 - y0) / 2)),
      sx = x1 - x0 - 2 * r,
      sy = y1 - y0 - 2 * r,
      q = (Math.PI * r) / 2;
    const parts = [
      [sx / 2, d => [w / 2 - d, y1]],
      [q, d => onCircle(x0 + r, y1 - r, r, 90 + (d / q) * 90)],
      [sy, d => [x0, y1 - r - d]],
      [q, d => onCircle(x0 + r, y0 + r, r, 180 + (d / q) * 90)],
      [sx, d => [x0 + r + d, y0]],
      [q, d => onCircle(x1 - r, y0 + r, r, 270 + (d / q) * 90)],
      [sy, d => [x1, y0 + r + d]],
      [q, d => onCircle(x1 - r, y1 - r, r, (d / q) * 90)],
      [sx / 2, d => [x1 - r - d, y1]]
    ];
    let d = u * parts.reduce((s, p) => s + p[0], 0);
    for (const [len, at] of parts) {
      if (d <= len) return at(d);
      d -= len;
    }
    return [w / 2, y1];
  }

  const NS = 'http://www.w3.org/2000/svg';
  const make = (tag, cls, parent, ns) => {
    const e = ns ? document.createElementNS(NS, tag) : document.createElement(tag);
    if (cls) e.setAttribute('class', cls);
    if (parent) parent.append(e);
    return e;
  };

  function create(el, { ids = {}, onColor = () => {}, onOpen = () => {}, onPlus = () => {} } = {}) {
    el.classList.add('vc');
    el.replaceChildren();
    const svg = make('svg', 'vc-svg', el, true);
    const lines = { other: make('path', 'vc-line other', svg, true), own: make('path', 'vc-line own', svg, true) };
    for (const l of Object.values(lines)) l.setAttribute('pathLength', '1');
    const segs = make('g', 'vc-segs', svg, true);
    const otherDot = make('button', 'vc-dot other', el);
    otherDot.type = 'button';
    otherDot.innerHTML = `<svg viewBox="-16 -16 32 32" aria-hidden="true">${[0, 1, 2, 3, 4]
      .map(k => {
        const [a, b] = [onCircle(0, 0, 14.5, 102 + k * 72), onCircle(0, 0, 14.5, 150 + k * 72)];
        return `<path class="vc-empty" d="M${a}A14.5 14.5 0 0 1 ${b}"/>`;
      })
      .join('')}<path class="vc-cross" d="M-5 0H5M0 -5V5"/></svg><u class="vc-time" hidden></u><b></b>`;
    const otherName = make('span', 'vc-name other', el);
    const dot = make('button', 'vc-dot own', el);
    dot.type = 'button';
    dot.id = ids.dot || '';
    dot.innerHTML = '<u class="vc-time" hidden></u><b></b>';
    const input = make('input', 'vc-name own', el);
    Object.assign(input, { placeholder: 'Name', maxLength: 40, autocomplete: 'off', id: ids.input || '' });
    input.setAttribute('aria-label', 'Name');
    const caret = make('i', 'vc-caret', el);
    caret.hidden = true;
    const plus = {};
    for (const who of ['other', 'own']) {
      const p = (plus[who] = make('button', 'vc-plus ' + who, el));
      p.type = 'button';
      p.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
      p.onclick = () => onPlus(who);
    }
    const cols = make('div', 'vc-cols cols', el);

    /* own: {name, color}; other: {name, color, online, plus} or null while nobody has taken that seat */
    let own = { name: '', color: PERSON_COLORS[0] },
      other = null,
      state = 'center',
      shape = null,
      open = 0,
      others = [],
      moving = false,
      joining = null,
      run = 0;
    const api = { el, input, flying: false };
    const isFull = () => state === 'center' || state === 'corner';

    function layout(s) {
      const vw = document.documentElement.clientWidth,
        vh = innerHeight;
      // full card: dot d 24, its line 18 away from the dot's centre (below it; above it for the other person),
      // and the name 4 away from the line, so both rows mirror each other
      const full = (w, rows) => {
        const names = rows > 1 && other ? [input.value, other.name] : [input.value],
          fs = Math.min(39, ...names.map(n => (39 * (w - 2 * PAD.x - 76)) / textWidth(n, 39))),
          ownCy = rows > 1 ? 78 : 38;
        const row = (cy, dir, on) => ({
          cx: PAD.x + 12,
          cy,
          d: 24,
          ini: 0,
          op: on,
          nx: (PAD.x + 12 + w - PAD.x) / 2,
          ny: dir > 0 ? cy + 14 : cy - 14 + fs * 0.7,
          fs,
          nw: w - 2 * PAD.x - 68,
          no: on,
          line: on,
          dy: 18 * dir,
          end: w - PAD.x
        });
        const o = row(rows > 1 ? 32 : ownCy, rows > 1 ? -1 : 1, rows > 1 ? 1 : 0);
        if (!other) o.no = o.line = 0;
        return {
          x: 0,
          y: 0,
          w,
          h: ownCy + 18 + (rows > 1 ? PAD.top : 20) + open * (rows > 1 ? 24 : 28),
          rad: 22,
          sh: 1,
          own: row(ownCy, 1, 1),
          other: o,
          seg: { mix: 0, r: 15, sw: 2.4, op: 1 - open },
          plus: 1
        };
      };
      if (s === 'center') {
        const w = Math.min(W, vw - 20);
        return { ...full(w, 1), x: (vw - w) / 2, y: Math.max(180, vh / 2 - 55) };
      }
      if (s === 'corner') {
        // only as wide as the two names need
        const need = Math.max(textWidth(input.value, 39), other ? textWidth(other.name, 39) : 0),
          w = Math.min(W, vw - 2 * EDGE, Math.max(114 + 26 * (others.length - 1), Math.ceil(need + 118)));
        return { ...full(w, 2), x: vw - w - EDGE, y: EDGE };
      }
      // on a board: both people side by side, small enough for the header bar
      if (s === 'stack') {
        const row = cx => ({
          dy: 18,
          end: W - PAD.x,
          cx,
          cy: 21,
          d: 30,
          ini: 1,
          op: 1,
          nx: cx,
          ny: 23,
          fs: 4,
          nw: 30,
          no: 0,
          line: 0
        });
        return {
          x: vw - 92 - EDGE,
          y: 5,
          w: 92,
          h: 42,
          rad: 15,
          sh: 0.25,
          own: row(68),
          other: row(24),
          seg: { mix: 1, r: 17, sw: 2.6, op: 1 },
          plus: 0
        };
      }
      const tw = Math.min(textWidth(input.value, 15), 160),
        w = Math.ceil(43 + tw + 15);
      const row = on => ({
        cx: 22,
        cy: 22,
        d: on ? 18 : 0,
        ini: 0,
        op: on,
        nx: 42 + tw / 2,
        ny: 27.5,
        fs: 15,
        nw: tw + 6,
        no: on,
        line: 0,
        dy: 18,
        end: W - PAD.x
      });
      return {
        x: vw - w - EDGE,
        y: EDGE,
        w,
        h: 44,
        rad: 15,
        sh: 0.25,
        own: row(1),
        other: row(0),
        seg: { mix: 0, r: 13, sw: 2.2, op: 1 },
        plus: 0
      };
    }

    const px = v => v.toFixed(2) + 'px';
    function place(e, x, y, w, h) {
      Object.assign(e.style, { left: px(x), top: px(y), width: px(w), height: px(h) });
    }
    function drawRow(who, r, d, name) {
      place(d, r.cx - r.d / 2, r.cy - r.d / 2, r.d, r.d);
      d.style.opacity = r.op;
      d.style.visibility = r.op < 0.02 ? 'hidden' : '';
      const b = d.querySelector('b');
      b.style.opacity = r.ini;
      b.style.fontSize = px(r.d * 0.42);
      const lh = r.fs * 1.3;
      place(name, r.nx - r.nw / 2, r.ny - r.fs, r.nw, lh);
      Object.assign(name.style, { fontSize: px(r.fs), lineHeight: px(lh), opacity: r.no });
      // the line grows out of the dot: from its centre down (or up), round the corner, along to the right
      const l = lines[who],
        s = Math.sign(r.dy) || 1,
        y = r.cy + r.dy;
      l.setAttribute('d', `M${r.cx} ${r.cy}V${y - 7 * s}Q${r.cx} ${y} ${r.cx + 7} ${y}H${r.end}`);
      l.style.strokeDashoffset = 1 - r.line;
      l.style.opacity = Math.min(1, r.line * 6);
    }
    function drawSegs(L) {
      const n = others.length,
        step = 360 / n,
        span = step - 24;
      let out = '';
      others.forEach((c, k) => {
        const pts = [];
        for (let i = 0; i <= 14; i++) {
          const deg = 90 + k * step + 12 + (span * i) / 14,
            a = onCircle(L.own.cx, L.own.cy, L.seg.r, deg),
            b = onRect(L.w, L.h, L.rad, 1.5, (deg - 90) / 360);
          pts.push([a[0] + (b[0] - a[0]) * L.seg.mix, a[1] + (b[1] - a[1]) * L.seg.mix]);
        }
        out += `<path stroke="${c}" stroke-width="${L.seg.sw}" d="M${pts.map(p => p.map(v => v.toFixed(2)).join(' ')).join('L')}"/>`;
      });
      segs.innerHTML = out;
      segs.style.opacity = L.seg.op;
    }
    function drawCaret() {
      const L = shape,
        a = input.selectionStart;
      const on = L && !moving && isFull() && document.activeElement === input && a === input.selectionEnd;
      caret.hidden = !on;
      if (!on) return;
      const r = L.own,
        v = input.value,
        all = v ? textWidth(v, r.fs) : 0,
        before = a ? textWidth(v.slice(0, a), r.fs) : 0,
        top = r.ny - r.fs * 0.7 - 4,
        x = r.nx - all / 2 + before - 1;
      place(caret, x, top, 2, r.cy + r.dy - top);
      caret.getAnimations().forEach(b => (b.currentTime = 0));
    }
    function draw(L) {
      shape = L;
      place(el, L.x, L.y, L.w, L.h);
      el.style.borderRadius = px(L.rad);
      el.style.boxShadow = `0 ${2 + 8 * L.sh}px ${8 + 32 * L.sh}px rgb(0 0 0 / ${0.05 + 0.15 * L.sh})`;
      drawRow('own', L.own, dot, input);
      drawRow('other', L.other, otherDot, otherName);
      drawSegs(L);
      placeCols(open);
      drawCaret();
      for (const who of ['own', 'other']) {
        const p = plus[who],
          on = L.plus > 0.98 && (who === 'own' ? state === 'corner' : state === 'corner' && other && other.plus);
        p.hidden = !on;
        place(p, L.w - PAD.x - 28, L[who].cy - 14, 28, 28);
      }
    }
    function paint() {
      el.style.setProperty('--pc', own.color);
      el.style.setProperty('--oc', other ? other.color : 'var(--mute)');
      otherDot.classList.toggle('empty', !other);
      otherDot.setAttribute('aria-label', other ? other.name : 'Einladen');
      otherDot.querySelector('b').textContent = other ? initial(other.name) : '';
      otherName.textContent = other ? other.name : '';
      dot.querySelector('b').textContent = initial(input.value);
      dot.setAttribute('aria-label', isFull() ? 'Farbe wählen' : own.name || 'Profil');
      const taken = [own.color, other && other.color];
      const free = PERSON_COLORS.filter(c => !taken.includes(c));
      // keep the order of the colours that are still free, so a swapped one stays in its place
      if (free.length !== others.length || free.some(c => !others.includes(c))) others = free;
      cols.replaceChildren(
        ...others.map((c, k) => {
          const b = make('button', '');
          b.type = 'button';
          b.dataset.c = c;
          b.style.setProperty('--hc', c);
          b.setAttribute('aria-label', 'Farbe ' + c);
          b.onclick = () => {
            choose(k);
          };
          return b;
        })
      );
      placeCols(open);
      onColor(own.color);
    }
    // t = 0: inside the ring, t = 1: spread out under the line, ending a little before it does
    function placeCols(t) {
      const L = shape || layout(state),
        n = others.length;
      cols.style.visibility = t > 0.01 ? 'visible' : 'hidden';
      [...cols.children].forEach((b, k) => {
        const x = PAD.x + 38 + (k * (L.w - 2 * PAD.x - 20 - 16 - 38)) / Math.max(1, n - 1),
          y = L.own.cy + L.own.dy + 4,
          [rx, ry] = onCircle(L.own.cx - 10, L.own.cy - 10, 15, 90 + (k + 0.5) * (360 / n));
        place(b, rx + (x - rx) * t, ry + (y - ry) * t, 20, 20);
        b.style.transform = `scale(${0.3 + 0.7 * t})`;
      });
    }
    function show(on) {
      if (!!open === on && (open === 0 || open === 1)) return Promise.resolve();
      const from = open,
        to = on ? 1 : 0;
      el.classList.toggle('open', on);
      return tween(on ? 320 : 230, t => {
        open = from + (to - from) * ease(t);
        if (!moving) draw(layout(state));
        placeCols(open);
      });
    }
    // the clicked colour flies onto the line and leaves the previous one behind in its place
    function choose(k) {
      if (api.flying) return;
      const b = cols.children[k],
        next = others[k],
        from = b.getBoundingClientRect(),
        to = dot.getBoundingClientRect();
      const f = make('i', 'vc-flyer', document.body);
      f.style.background = next;
      place(f, from.x, from.y, from.width, from.width);
      // the previous colour is in the slot from the moment the new one takes off
      b.style.setProperty('--hc', own.color);
      api.flying = true;
      tween(300, t => {
        const r = lerp({ x: from.x, y: from.y, s: from.width }, { x: to.x, y: to.y, s: to.width }, ease(t));
        place(f, r.x, r.y, r.s, r.s);
      }).then(() => {
        others[k] = own.color;
        own.color = next;
        paint();
        draw(layout(state));
        f.remove();
        api.flying = false;
      });
    }

    function go(next, animate = true) {
      const from = shape,
        id = ++run;
      state = next;
      el.dataset.state = next;
      const full = isFull();
      input.readOnly = !full;
      input.tabIndex = full ? 0 : -1;
      if (!full) input.blur();
      paint();
      if (!animate || !from || el.hidden) {
        moving = false;
        draw(layout(next));
        return Promise.resolve();
      }
      moving = true;
      return tween(620, t => {
        if (id !== run) return;
        draw(t === 1 ? layout(next) : lerp(from, layout(next), ease(t)));
      }).then(() => {
        if (id === run) moving = false;
      });
    }

    // someone took the free seat: their segment leaves the outline, colours the grey ring and fills it
    function welcome(color) {
      const k = others.indexOf(color),
        seg = k < 0 ? null : segs.children[k],
        from = seg
          ? seg
              .getAttribute('d')
              .slice(1)
              .split('L')
              .map(p => p.split(' ').map(Number))
          : null,
        L = shape,
        step = 360 / others.length,
        start = 90 + Math.max(0, k) * step + 12,
        span = step - 24;
      const g = make('g', 'vc-join', svg, true),
        fly = make('path', '', g, true),
        fill = make('circle', '', g, true);
      if (seg) seg.style.opacity = 0;
      const R = 14.5,
        o = L.other;
      fly.setAttribute('stroke', color);
      fill.setAttribute('stroke', color);
      fill.setAttribute('cx', o.cx);
      fill.setAttribute('cy', o.cy);
      joining = tween(1500, t => {
        const a = ease(Math.min(1, t / 0.4)),
          b = ease(Math.min(1, Math.max(0, (t - 0.35) / 0.25))),
          c = ease(Math.min(1, Math.max(0, (t - 0.65) / 0.35)));
        if (from) {
          fly.setAttribute(
            'd',
            'M' +
              from
                .map(([x, y], i) => {
                  const [tx, ty] = onCircle(o.cx, o.cy, R, start + (i / 14) * span);
                  return `${x + (tx - x) * a} ${y + (ty - y) * a}`;
                })
                .join('L')
          );
          fly.style.opacity = 1 - b;
        }
        // the ring takes the colour, then grows inwards until it is a full dot
        const outer = R + 1.5 + c * (o.d / 2 - R - 1.5),
          width = 3 + c * (outer - 3);
        fill.setAttribute('r', outer - width / 2);
        fill.setAttribute('stroke-width', width);
        fill.style.opacity = b;
        // it colours in from where the segment landed, both ways round
        fill.setAttribute('transform', `rotate(${start + span / 2 - b * 180} ${o.cx} ${o.cy})`);
        fill.style.strokeDasharray = c ? 'none' : `${b * 2 * Math.PI * R} 999`;
      }).then(() => {
        joining = null;
        g.remove();
        paint();
        draw(layout(state));
      });
    }

    // an invite that is running: the dot it is for fills up and empties clockwise until it expires (exp 0: never)
    let timing = 0;
    function timer(which, exp, ttl) {
      const id = ++timing;
      for (const [who, d] of [
        ['own', dot],
        ['other', otherDot]
      ]) {
        d.classList.toggle('timing', who === which);
        d.querySelector('.vc-time').hidden = who !== which;
      }
      if (!which) return;
      const t = (which === 'own' ? dot : otherDot).querySelector('.vc-time');
      const step = () => {
        if (id !== timing) return;
        const left = exp ? Math.min(1, Math.max(0, (exp - Date.now()) / ttl)) : 1;
        t.style.setProperty('--gone', 1 - left + 'turn');
        if (exp && left > 0) setTimeout(step, 250);
      };
      step();
    }

    Object.defineProperties(api, {
      state: { get: () => state },
      color: { get: () => own.color },
      moving: { get: () => moving }
    });
    Object.assign(api, {
      go,
      timer,
      collapse: () => show(false),
      /* what the card says. While it is open for editing, name and colour belong to the user. */
      data(nextOwn, nextOther = null) {
        const arrived = shape && state === 'stack' && !moving && !other && nextOther && api.watching;
        if (!isFull() || el.hidden) {
          own = { ...nextOwn };
          input.value = own.name;
        }
        other = nextOther;
        if (joining) return;
        if (arrived) {
          el.style.setProperty('--oc', other.color);
          other = null;
          welcome(nextOther.color);
          other = nextOther;
          return;
        }
        paint();
        if (!moving) draw(layout(state));
      },
      // puts name and colour back to what they were before editing
      reset(nextOwn) {
        own = { ...nextOwn };
        input.value = own.name;
        paint();
      },
      watching: false
    });

    for (const e of ['focus', 'blur', 'keyup', 'click', 'select']) input.addEventListener(e, drawCaret);
    document.addEventListener('selectionchange', () => document.activeElement === input && drawCaret());
    input.addEventListener('input', () => {
      dot.querySelector('b').textContent = initial(input.value);
      if (!moving) draw(layout(state));
    });
    dot.onclick = () => {
      if (moving) return;
      if (!isFull()) return onOpen();
      show(!el.classList.contains('open'));
    };
    otherDot.onclick = () => {
      if (moving) return;
      if (!other) return onPlus('invite');
      if (!isFull()) onOpen();
    };
    el.addEventListener('click', e => {
      if (!isFull() && !moving && !e.target.closest('button')) onOpen();
    });
    addEventListener('resize', () => {
      if (!moving && !el.hidden) draw(layout(state));
    });
    document.fonts && document.fonts.ready.then(() => !moving && !el.hidden && shape && draw(layout(state)));
    return api;
  }

  return { create };
})();
