/* ================= render all ================= */
function capture() {
  const a = document.activeElement;
  if (!a || !a.dataset || !a.dataset.key) return null;
  return { k: a.dataset.key, v: a.value, s: a.selectionStart, e: a.selectionEnd };
}
function restore(c) {
  if (!c) return;
  const el = document.querySelector(`[data-key="${CSS.escape(c.k)}"]`);
  if (!el) return;
  el.value = c.v;
  el.focus({ preventScroll: true });
  try {
    el.setSelectionRange(c.s, c.e);
  } catch (e) {}
}
function selActive() {
  const s = getSelection(),
    a = document.activeElement;
  return (
    (a && a.isContentEditable && world.contains(a)) ||
    (s && !s.isCollapsed && s.anchorNode && world.contains(s.anchorNode))
  );
}
let srT = 0;
function safeRender() {
  if (down || drag || selActive()) {
    pending = true;
    return;
  }
  if (!srT)
    srT = setTimeout(() => {
      srT = 0;
      if (down || drag || selActive()) pending = true;
      else render();
    }, 0);
}
function flush() {
  if (pending && !down && !drag && !selActive()) {
    pending = false;
    render();
  }
}
function finalizeFresh() {
  for (const id of [...fresh]) {
    if (id === sel || id === editingId) continue;
    fresh.delete(id);
    const it = items.get(id);
    if (it && isEmpty(it)) {
      const as = byType('ref').filter(r => r.dst && r.dst.id === id);
      items.delete(id);
      w(ref(id).delete());
      as.forEach(r => {
        items.delete(r.id);
        w(ref(r.id).delete());
      });
      const top = undoStack[undoStack.length - 1];
      if (Array.isArray(top) && top.some(e => e.id === id)) undoStack.pop();
    }
  }
}
/* speech input – simulated for now. Later: stream audio to the local STT service and feed its
   partial/final events into recUpdate(); nothing else needs to change. */
const stt = { on: false, final: '', partial: '', t0: 0, iv: 0, tick: 0, words: [], wi: 0 };
const FAKE = [
  'Ich merke gerade, dass mich das immer noch beschäftigt.',
  'Mir ist wichtig, dass wir das heute in Ruhe zu Ende bringen.',
  'Kannst du mir nochmal sagen, wie du das gemeint hast?',
  'Ich glaube, wir meinen eigentlich beide dasselbe, nur mit anderen Worten.'
];
function recUpdate() {
  const c = $('#comp'),
    n = c && c.closest('.now');
  if (!c) return;
  n.classList.toggle('rec', stt.on);
  const b = n.querySelector('.micb');
  if (b) {
    b.innerHTML = ic(stt.on ? 'stopq' : 'mic');
    b.dataset.tip = stt.on ? 'Aufnahme beenden' : 'Einsprechen';
  }
  if (stt.on) {
    c.value = (stt.final + stt.partial).trimStart();
    const s = Math.floor((Date.now() - stt.t0) / 1000),
      t = n.querySelector('.rect');
    if (t) t.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
}
/* time picker: big clock, first the hour, then the minutes (like on a phone alarm) */
// inside a modal dialog the pickers must belong to it, or they would open behind it
const pickerHost = () => [...document.querySelectorAll('dialog[open]')].at(-1) || document.body;
// options: seconds adds a third dial, approx: false hides the "about" switch
function openClock(init, ap0, cb, had = true, { seconds = false, approx = true } = {}) {
  if (typeof ap0 === 'function') {
    cb = ap0;
    ap0 = false;
  }
  let ap = !!ap0;
  let [H, M, S = 0] = (init || '12:00').split(':').map(Number);
  if (isNaN(H)) H = 12;
  if (isNaN(M)) M = 0;
  let mode = 'h';
  const ov = document.createElement('div');
  ov.id = 'clock';
  pickerHost().appendChild(ov);
  const R0 = 104,
    R1 = 70,
    C = 130;
  const draw = () => {
    const nums = [];
    if (mode === 'h') {
      for (let i = 1; i <= 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        nums.push([i, R0, a]);
        nums.push([i === 12 ? 0 : i + 12, R1, a]);
      }
    } else for (let i = 0; i < 60; i += 5) nums.push([i, R0, (i / 60) * Math.PI * 2]);
    const val = mode === 'h' ? H : mode === 'm' ? M : S,
      isIn = mode === 'h' && (H === 0 || H > 12),
      ang = mode === 'h' ? ((H % 12) / 12) * Math.PI * 2 : (val / 60) * Math.PI * 2,
      rr = isIn ? R1 : R0,
      hx = C + Math.sin(ang) * rr,
      hy = C - Math.cos(ang) * rr;
    ov.innerHTML = `<div class="ck-card"><div class="cal-top"><button type="button" class="ap${ap ? ' on' : ''}" data-ap="1" aria-pressed="${ap}" aria-label="ungefähr"${approx ? '' : ' hidden'}>~</button><div class="ck-head"><button type="button" data-m="h" class="${mode === 'h' ? 'on' : ''}">${String(H).padStart(2, '0')}</button>:<button type="button" data-m="m" class="${mode === 'm' ? 'on' : ''}">${String(M).padStart(2, '0')}</button>${seconds ? `:<button type="button" data-m="s" class="${mode === 's' ? 'on' : ''}">${String(S).padStart(2, '0')}</button>` : ''}</div><button type="button" class="cok" data-ok="1" aria-label="Übernehmen">${ic('check')}</button></div>
   <svg class="ck-dial" viewBox="0 0 260 260" width="260" height="260"><circle cx="${C}" cy="${C}" r="126" class="ck-face"/><line x1="${C}" y1="${C}" x2="${hx}" y2="${hy}" class="ck-hand"/><circle cx="${C}" cy="${C}" r="4" class="ck-dot"/><circle cx="${hx}" cy="${hy}" r="17" class="ck-sel"/>
   ${nums.map(([n, r, a]) => `<text x="${C + Math.sin(a) * r}" y="${C - Math.cos(a) * r + 5}" class="${r === R1 ? 'in' : ''}${n === val ? ' on' : ''}">${mode === 'h' ? n : String(n).padStart(2, '0')}</text>`).join('')}</svg>
   <div class="ck-bot"><button type="button" class="cdel" data-clr="1" aria-label="Uhrzeit entfernen"${had ? '' : ' disabled'}>${ic('trash')}</button><span class="sp"></span><button type="button" data-x="0" aria-label="Abbrechen">${ic('x')}</button></div>
   </div>`;
  };
  const pick = (e, final) => {
    const sv = ov.querySelector('.ck-dial'),
      r = sv.getBoundingClientRect(),
      x = ((e.clientX - r.left) / r.width) * 260 - C,
      y = ((e.clientY - r.top) / r.height) * 260 - C;
    let a = Math.atan2(x, -y);
    if (a < 0) a += Math.PI * 2;
    const dist = Math.hypot(x, y);
    if (mode === 'h') {
      let h = Math.round((a / (Math.PI * 2)) * 12) % 12;
      if (dist < (R0 + R1) / 2) h = h === 0 ? 0 : h + 12;
      else if (h === 0) h = 12;
      H = h;
      draw();
      if (final) {
        mode = 'm';
        setTimeout(draw, 150);
      }
    } else {
      const n = Math.round((a / (Math.PI * 2)) * 60) % 60;
      if (mode === 'm') M = n;
      else S = n;
      draw();
      if (final && mode === 'm' && seconds) {
        mode = 's';
        setTimeout(draw, 150);
      }
    }
  };
  let dn = false;
  let clr = false;
  const close = commit => {
    ov.remove();
    removeEventListener('keydown', kd, true);
    if (commit) cb(clr ? '' : String(H).padStart(2, '0') + ':' + String(M).padStart(2, '0') + (seconds ? ':' + String(S).padStart(2, '0') : ''), ap);
  };
  const kd = e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(false);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    }
  };
  addEventListener('keydown', kd, true);
  ov.addEventListener('click', e => {
    if (e.target === ov) close(true);
  });
  ov.addEventListener('pointerdown', e => {
    if (e.target === ov) return;
    if (e.target.closest('[disabled]')) return;
    if (e.target.closest('[data-clr]')) {
      clr = true;
      close(true);
      return;
    }
    if (e.target.closest('[data-ok]')) {
      close(true);
      return;
    }
    if (e.target.closest('[data-x]')) {
      close(false);
      return;
    }
    if (e.target.closest('[data-ap]')) {
      ap = !ap;
      draw();
      return;
    }
    const m = e.target.closest('[data-m]');
    if (m) {
      mode = m.dataset.m;
      draw();
      return;
    }
    if (e.target.closest('.ck-dial')) {
      dn = true;
      pick(e, false);
    }
  });
  ov.addEventListener('pointermove', e => {
    if (dn) pick(e, false);
  });
  ov.addEventListener('pointerup', e => {
    if (dn) {
      dn = false;
      pick(e, true);
    }
  });
  draw();
}
const fmtD = d => {
  const x = new Date(d + 'T12:00');
  return isNaN(x)
    ? d
    : x
        .toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' })
        .replace(',', '');
};
function openCal(init, ap0, cb, { approx = true } = {}) {
  let ap = !!ap0,
    selD = init || '',
    v = new Date((init || iso(new Date())) + 'T12:00');
  if (isNaN(v)) v = new Date();
  let Y = v.getFullYear(),
    Mo = v.getMonth(),
    view = 'd',
    Y0 = Y - (Y % 12);
  const ov = document.createElement('div');
  ov.id = 'clock';
  ov.className = 'cal';
  pickerHost().appendChild(ov);
  const today = iso(new Date()),
    MN = [...Array(12)].map((_, i) => new Date(2000, i, 15).toLocaleDateString('de-DE', { month: 'short' }));
  const draw = () => {
    let body = '',
      nav = '';
    if (view === 'd') {
      const first = new Date(Y, Mo, 1),
        off = (first.getDay() + 6) % 7,
        n = new Date(Y, Mo + 1, 0).getDate(),
        cells = [];
      for (let i = 0; i < off; i++) cells.push('<i></i>');
      for (let d = 1; d <= n; d++) {
        const k = iso(new Date(Y, Mo, d, 12));
        cells.push(`<button type="button" data-d="${k}" class="${k === selD ? 'on' : ''}${k === today ? ' td' : ''}">${d}</button>`);
      }
      nav = `<button type="button" class="cv" data-v="m">${first.toLocaleDateString('de-DE', { month: 'long' })}</button><button type="button" class="cv" data-v="y">${Y}</button>`;
      body = `<div class="cal-g">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(x => `<em>${x}</em>`).join('')}${cells.join('')}</div>`;
    } else if (view === 'm') {
      nav = `<button type="button" class="cv" data-v="y">${Y}</button>`;
      body = `<div class="cal-m">${MN.map((m, i) => `<button type="button" data-mo="${i}" class="${i === Mo ? 'on' : ''}">${m}</button>`).join('')}</div>`;
    } else {
      nav = `<span class="cv">${Y0} – ${Y0 + 11}</span>`;
      body = `<div class="cal-m">${[...Array(12)].map((_, i) => `<button type="button" data-y="${Y0 + i}" class="${Y0 + i === Y ? 'on' : ''}${Y0 + i === new Date().getFullYear() ? ' td' : ''}">${Y0 + i}</button>`).join('')}</div>`;
    }
    const sd = new Date(selD + 'T12:00');
    ov.innerHTML = `<div class="ck-card"><div class="cal-top"><button type="button" class="ap${ap ? ' on' : ''}" data-ap="1" aria-pressed="${ap}" aria-label="ungefähr"${selD ? '' : ' disabled'}${approx ? '' : ' hidden'}>~</button><div class="ck-head cal-h"><span>${selD && !isNaN(sd) ? sd.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', '') : '–'}</span></div><button type="button" class="cok" data-ok="1" aria-label="Übernehmen">${ic('check')}</button></div>
   <div class="cal-nav"><button type="button" data-n="-1" aria-label="zurück">${ic('cl')}</button><span class="cvs">${nav}</span><button type="button" data-n="1" aria-label="weiter">${ic('cr')}</button></div>${body}<div class="ck-bot"><button type="button" class="cdel" data-clr="1" aria-label="Datum entfernen"${init ? '' : ' disabled'}>${ic('trash')}</button><span class="sp"></span><button type="button" data-x="0" aria-label="Abbrechen">${ic('x')}</button></div></div>`;
  };
  const close = commit => {
    ov.remove();
    removeEventListener('keydown', kd, true);
    if (commit) cb(selD, ap);
  };
  const kd = e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(false);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    }
  };
  addEventListener('keydown', kd, true);
  ov.addEventListener('click', e => {
    if (e.target === ov) close(true);
  });
  ov.addEventListener('pointerdown', e => {
    if (e.target === ov) return;
    if (e.target.closest('[data-ap]')) {
      ap = !ap;
      draw();
      return;
    }
    const nb = e.target.closest('[data-n]');
    if (nb) {
      const k = +nb.dataset.n;
      if (view === 'd') {
        Mo += k;
        if (Mo < 0) {
          Mo = 11;
          Y--;
        }
        if (Mo > 11) {
          Mo = 0;
          Y++;
        }
      } else if (view === 'm') Y += k;
      else Y0 += 12 * k;
      draw();
      return;
    }
    const cv = e.target.closest('.cv[data-v]');
    if (cv) {
      view = cv.dataset.v;
      if (view === 'y') Y0 = Y - (Y % 12);
      draw();
      return;
    }
    const mo = e.target.closest('[data-mo]');
    if (mo) {
      Mo = +mo.dataset.mo;
      view = 'd';
      draw();
      return;
    }
    const yy = e.target.closest('[data-y]');
    if (yy) {
      Y = +yy.dataset.y;
      view = 'm';
      draw();
      return;
    }
    if (e.target.closest('[disabled]')) return;
    if (e.target.closest('[data-clr]')) {
      selD = '';
      close(true);
      return;
    }
    if (e.target.closest('[data-ok]')) {
      close(true);
      return;
    }
    if (e.target.closest('[data-x]')) {
      close(false);
      return;
    }
    const d = e.target.closest('[data-d]');
    if (d) {
      selD = selD === d.dataset.d ? '' : d.dataset.d;
      draw();
      return;
    }
  });
  draw();
}
function startRec() {
  if (!needMe()) return;
  const c = $('#comp');
  stt.on = true;
  stt.final = c && c.value ? c.value.trim() + ' ' : '';
  stt.partial = '';
  stt.t0 = Date.now();
  stt.words = FAKE[Math.floor(Math.random() * FAKE.length)].split(' ');
  stt.wi = 0;
  clearInterval(stt.iv);
  stt.iv = setInterval(() => {
    if (stt.wi < stt.words.length) {
      stt.partial += (stt.partial ? ' ' : '') + stt.words[stt.wi++];
    } else if (stt.partial) {
      stt.final += stt.partial + ' ';
      stt.partial = '';
      stt.words = FAKE[Math.floor(Math.random() * FAKE.length)].split(' ');
      stt.wi = 0;
      stt.tick = 6;
    } else if (stt.tick > 0) stt.tick--;
    recUpdate();
  }, 230);
  recUpdate();
}
function stopRec() {
  stt.on = false;
  clearInterval(stt.iv);
  const c = $('#comp');
  const v = (stt.final + stt.partial).trim();
  stt.final = stt.partial = '';
  recUpdate();
  if (c) {
    c.value = v;
    c.focus();
    c.setSelectionRange(v.length, v.length);
  }
}
let spk = null,
  refEdit = null,
  hvKeep = null,
  refFocus = null;
let histOpen = null,
  focusEd = null,
  lastPt = null,
  lastSelR = null,
  roleOpen = false,
  whenOpen = {},
  cmOpen = false;
function render() {
  const settle = holdInput();
  lookups = new Map();
  try {
    renderNow();
  } finally {
    lookups = null;
  }
  settle();
}
function renderNow() {
  pending = false;
  rendering = true;
  finalizeFresh();
  lookups.clear();
  const c = capture();
  renderTop();
  renderTools();
  const pn = $('#panel');
  pn.hidden = true;
  if (!cur) {
    ['#flow', '#free', '#lines', '#lunder', '#rail', '#cmts', '#rpop'].forEach(s => ($(s).innerHTML = ''));
    rendering = false;
    return;
  }
  if (sel && !items.has(sel)) sel = null;
  if (sel !== lastSelR) {
    const pv = items.get(lastSelR);
    lastSelR = sel;
    refEdit = null;
    roleOpen = false;
    histOpen = null;
    whenOpen = {};
    cmOpen = false;
    metaPane = '';
    room && room.presence({ sel: sel || null }).catch(() => {});
  }
  times = resolveTimes();
  sizeBoard();
  renderFlow();
  renderRail();
  renderLines(linkFrom && lastPt ? { from: linkFrom, ...lastPt } : null);
  renderComments();
  if (cmtRefs()) renderLines(linkFrom && lastPt ? { from: linkFrom, ...lastPt } : null);
  drawHits();
  renderPicked();
  publishPicked();
  renderSpace();
  renderScene();
  renderCursors();
  drawMini();
  placeHlDot();
  $('#rpop').innerHTML = refPopHTML();
  if (stt.on) recUpdate();
  rendering = false;
  if (!$('#selbar').hidden && !selInfo()) $('#selbar').hidden = true;
  if (focusEd) {
    const el = document.querySelector(`[data-key="${CSS.escape(focusEd)}"]`);
    focusEd = null;
    if (el) {
      el.focus({ preventScroll: true });
      if (el.isContentEditable) {
        const rg = document.createRange();
        rg.selectNodeContents(el);
        rg.collapse(false);
        const sl = getSelection();
        sl.removeAllRanges();
        sl.addRange(rg);
      } else
        try {
          el.setSelectionRange(el.value.length, el.value.length);
        } catch (e) {}
    }
  } else restore(c);
}
const cmtBusy = () => {
  const a = document.activeElement;
  return a && a !== document.body && $('#cmts').contains(a);
};
let hlHover = null,
  hlHoverT = 0;
document.addEventListener('pointerover', e => {
  if (!me || !e.target.closest) return;
  const h = e.target.closest('#world .hl');
  if (h && !e.target.closest('.ce')) {
    clearTimeout(hlHoverT);
    const id = h.dataset.hl.split(' ')[0];
    if (hlHover !== id) {
      hlHover = id;
      placeHlDot();
    }
  } else if (hlHover && !e.target.closest('#hldot')) {
    clearTimeout(hlHoverT);
    hlHoverT = setTimeout(() => {
      hlHover = null;
      placeHlDot();
    }, 350);
  }
});
// one anchor for markings and pills (hover/selection), and the moving source dot for every reference being drawn
function anchorElRect(id) {
  const it = items.get(id);
  if (!it) return null;
  if (it.type === 'hl') {
    const el = world.querySelector(`.hl[data-hl~="${CSS.escape(id)}"]`);
    return el ? wrect(el) : null;
  }
  if (it.type === 'ref') return pillRect.get(id) || null;
  const el = world.querySelector(`#flow .it[data-id="${CSS.escape(id)}"]`);
  return el ? wrect(el) : null;
}
let pillHover = null,
  pillHoverT = 0;
function placeHlDot() {
  let d = $('#hldot');
  const typ = x => (items.get(x) || {}).type;
  const hid = linkFrom ? linkFrom : sel && typ(sel) === 'hl' ? sel : hlHover || pillHover;
  const r = me && hid && (linkFrom || typ(hid) === 'hl' || typ(hid) === 'ref') ? anchorElRect(hid) : null;
  if (!r || (!linkFrom && typ(hid) === 'ref' && sel === hid)) {
    if (d) d.remove();
    return;
  }
  if (!d) {
    d = document.createElement('span');
    d.id = 'hldot';
    d.className = 'rh';
    d.dataset.tipk = 'rh';
    d.innerHTML = ic('ref');
    world.appendChild(d);
  }
  d.dataset.rh = hid;
  d.classList.toggle('on', linkFrom === hid);
  d.classList.toggle('pale', !linkFrom && sel !== hid);
  if (linkFrom === hid && lastPt) {
    const q = rayRect(r, lastPt);
    d.style.left = q.x + 'px';
    d.style.top = q.y + 'px';
  } else {
    d.style.left = r.x + r.w / 2 + 'px';
    d.style.top = r.y - (linkFrom === hid ? 0 : 4) + 'px';
  }
}
document.addEventListener('pointerover', e => {
  if (!me || !e.target.closest) return;
  const pl = null,
    ov = e.target.closest('#hldot');
  if (pl) {
    clearTimeout(pillHoverT);
    if (pillHover !== pl.dataset.rid) {
      pillHover = pl.dataset.rid;
      placeHlDot();
    }
  } else if (pillHover && !ov) {
    clearTimeout(pillHoverT);
    pillHoverT = setTimeout(() => {
      pillHover = null;
      placeHlDot();
    }, 350);
  }
});
function relayout() {
  if (!cur) return;
  const settle = holdInput();
  world.querySelectorAll('#flow .it').forEach(el => el.classList.toggle('short', el.offsetHeight < 100));
  settle();
  placeHlDot();
  renderRail();
  renderLines(linkFrom && lastPt ? { from: linkFrom, ...lastPt } : null);
  if (!cmtBusy()) renderComments();
  if (cmtRefs()) renderLines(linkFrom && lastPt ? { from: linkFrom, ...lastPt } : null);
  drawHits();
  drawMini();
  const rp = $('#rpop .refpop'),
    g = sel && geo.get(sel);
  if (rp && g) {
    rp.style.left = (g.px ?? g.mx - 12) - 4 + 'px';
    rp.style.top = (g.py ?? g.my - 12) - 6 + 'px';
  }
}
let rq = 0;
const relayoutSoon = () => {
  cancelAnimationFrame(rq);
  rq = requestAnimationFrame(relayout);
};

