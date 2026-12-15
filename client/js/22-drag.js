/* ================= drag ================= */
function startDrag(e, el) {
  const id = el.dataset.id,
    p = toWorld(e.clientX, e.clientY),
    live = (items.get(id) || {}).mode === 'free';
  if ((items.get(id) || {}).role === 'abschnitt' && el.closest('.secw')) el = el.closest('.secw');
  const r = wrect(el);
  const gh = el.cloneNode(true);
  gh.classList.add('ghost');
  gh.classList.remove('sel');
  gh.style.left = r.x + 'px';
  gh.style.top = r.y + 'px';
  gh.style.width = r.w + 'px';
  if (live) {
    gh.classList.add('phantom');
    gh.querySelectorAll('[data-key],[data-id],[data-tx]').forEach(x => {
      x.removeAttribute('data-key');
      x.removeAttribute('data-id');
      x.removeAttribute('data-tx');
    });
  }
  world.appendChild(gh);
  if (!live) el.classList.add('dragsrc');
  else el.classList.add('moving');
  const dl = document.createElement('div');
  dl.id = 'dropline';
  dl.hidden = true;
  dl.innerHTML = `<i>${ic('plus')}</i>`;
  world.appendChild(dl);
  const it = items.get(id) || {};
  drag = {
    id,
    el,
    gh,
    dl,
    dx: p.x - r.x,
    dy: p.y - r.y,
    sec: it.role === 'abschnitt',
    blk: el.classList.contains('secw'),
    live,
    srcY: r.y + r.h / 2,
    ph: null,
    tgt: null
  };
  vp.setPointerCapture(e.pointerId);
  e.preventDefault();
}
let dragRq = 0;
const inFlowX = () => true;
let railPrev = null;
function simTimes(id, ord) {
  const keep = items.get(id);
  items.set(id, { ...keep, ord });
  const m = resolveTimes();
  items.set(id, keep);
  return m;
}
// times as if the dragged card were dropped here; new conflicts are marked together with the time they contradict
function dragPreview(p) {
  if (!drag || drag.live) return;
  const ord = ordAtY(p.y, drag.id).ord,
    tm = simTimes(drag.id, ord),
    bad = new Set();
  const keep = items.get(drag.id);
  items.set(drag.id, { ...keep, ord });
  const order = flowItems();
  items.set(drag.id, keep);
  let last = null;
  for (const it of order) {
    const t = tm.get(it.id);
    if (!t) continue;
    if (t.conflict) {
      const was = times.get(it.id);
      if (!(was && was.conflict) || it.id === drag.id) {
        bad.add(it.id);
        if (last) bad.add(last);
      }
    } else last = it.id;
  }
  railPrev = { id: drag.id, tm, bad };
  renderRail();
}
// cards: the pale copy moves into a real gap at the target, the others make room
function placeGap(p) {
  const d = drag,
    o = ordAtY(p.y, d.id),
    ds = dropSec(p.y, d.id),
    f = flowItems().map(x => x.id),
    i = f.indexOf(d.id);
  const srcSec = (() => {
    const s0 = sectionOf(num((items.get(d.id) || {}).ord), d.id);
    return s0 ? s0.id : null;
  })();
  const same =
    o.ord > num((items.get(f[i - 1]) || {}).ord ?? -1e9) &&
    o.ord < num((items.get(f[i + 1]) || {}).ord ?? 1e9) &&
    !ds.below &&
    !ds.above &&
    (ds.sec || null) === srcSec;
  if (same) {
    if (d.ph) {
      d.ph.remove();
      d.ph = null;
    }
    if (d.og) {
      d.og.remove();
      d.og = null;
    }
    d.el.style.display = '';
    d.tgt = null;
    return;
  }
  let ref = null,
    where = 'before';
  const secOf = el => el && el.closest('.secw');
  if (ds.above) {
    ref = ds.el;
    where = 'before';
  } else if (ds.below) {
    ref = ds.el;
    where = 'after';
  } else if (o.el && o.before) {
    if (ds.sec && secOf(o.el) !== ds.el) {
      const cs = [...ds.el.querySelectorAll(':scope > .it')].filter(
        x => x.dataset.id !== d.id && x.dataset.id !== ds.sec && !x.classList.contains('ghost')
      );
      ref = cs[cs.length - 1] || ds.el.querySelector(':scope > .it');
      where = 'after';
    } else if ((items.get(o.el.dataset.id) || {}).role === 'abschnitt') {
      ref = secOf(o.el) || o.el;
      where = 'before';
    } else {
      ref = o.el;
      where = 'before';
    }
  } else if (o.el) {
    if (secOf(o.el) && !ds.sec) {
      ref = secOf(o.el);
      where = 'after';
    } else {
      ref = o.el;
      where = 'after';
    }
  } else {
    ref = $('#flow .now');
    where = 'before';
  }
  if (!ref) return;
  if (!d.ph) {
    d.ph = document.createElement('div');
    d.ph.className = 'dph';
    d.gh.classList.add('snap');
    for (const k of ['left', 'top', 'width', 'transform', 'position']) d.gh.style.removeProperty(k);
    d.ph.appendChild(d.gh);
  }
  const want = where === 'before' ? ref : ref.nextSibling;
  if (d.ph.parentNode !== ref.parentNode || d.ph.nextSibling !== want) ref.parentNode.insertBefore(d.ph, want);
  if (!d.og) {
    d.og = document.createElement('div');
    d.og.className = 'dorig';
    d.el.parentNode.insertBefore(d.og, d.el);
  }
  d.el.style.display = 'none';
  d.gh.style.visibility = 'visible';
  d.tgt = { ord: o.ord, sec: ds.sec || null };
}
function ghostRef() {
  let sv = $('#dgr');
  const d = drag;
  if (!d || !d.og || !d.ph || !d.ph.isConnected) {
    if (sv) sv.remove();
    return;
  }
  if (!sv) {
    sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    sv.id = 'dgr';
    world.appendChild(sv);
  }
  const a = wrect(d.og),
    b = wrect(d.gh),
    E = FX + FW,
    P = { x: E, y: a.y + a.h / 2 },
    Q = { x: E + 1, y: b.y + Math.min(22, b.h / 2) },
    dd = Math.min(260, 30 + Math.abs(Q.y - P.y) * 0.28),
    up = Q.y < P.y ? -1 : 1;
  sv.innerHTML = `<path d="M${P.x},${P.y} C${P.x + dd},${P.y} ${Q.x + dd},${Q.y} ${Q.x + 9},${Q.y}" fill="none" stroke="var(--acc)" stroke-width="1.8" stroke-dasharray="5 4" opacity=".85"/><path d="M${Q.x + 10},${Q.y - 5} L${Q.x + 1},${Q.y} L${Q.x + 10},${Q.y + 5}" fill="none" stroke="var(--acc)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>`;
}
function placeBlock(p) {
  const d = drag,
    flow = $('#flow');
  const blocks = [...flow.children].filter(
    x =>
      (x.classList.contains('it') || x.classList.contains('secw')) &&
      x !== d.el &&
      x !== d.ph &&
      x.style.display !== 'none'
  );
  let ref = null;
  for (const b of blocks) {
    const r = wrect(b);
    if (p.y < r.y + r.h / 2) {
      ref = b;
      break;
    }
  }
  const nextOf = el => {
    let n = el.nextElementSibling;
    while (n && !(n.classList.contains('it') || n.classList.contains('secw'))) n = n.nextElementSibling;
    return n;
  };
  if (ref === nextOf(d.el) || (!ref && !nextOf(d.el))) {
    if (d.ph) {
      d.ph.remove();
      d.ph = null;
    }
    if (d.og) {
      d.og.remove();
      d.og = null;
    }
    d.el.style.display = '';
    d.tgt = null;
    return;
  }
  if (!d.ph) {
    d.ph = document.createElement('div');
    d.ph.className = 'dph';
    d.gh.classList.add('snap');
    for (const k of ['left', 'top', 'width', 'transform', 'position']) d.gh.style.removeProperty(k);
    d.ph.appendChild(d.gh);
  }
  const want = ref || flow.querySelector('.now');
  if (d.ph.nextSibling !== want) flow.insertBefore(d.ph, want);
  if (!d.og) {
    d.og = document.createElement('div');
    d.og.className = 'dorig';
    d.el.parentNode.insertBefore(d.og, d.el);
  }
  d.el.style.display = 'none';
  d.tgt = { before: ref ? (ref.classList.contains('secw') ? ref.dataset.sec : ref.dataset.id) : null };
}
function dropBlock(d) {
  const s0 = items.get(d.id);
  if (!s0 || !d.tgt) return false;
  const f = flowItems(),
    inB = x => x.id === d.id || (num(x.ord) > num(s0.ord) && s0.endOrd != null && num(x.ord) <= num(s0.endOrd)),
    blk = f.filter(inB),
    rest = f.filter(x => !inB(x));
  const ni = d.tgt.before ? rest.findIndex(x => x.id === d.tgt.before) : rest.length,
    prev = rest[ni - 1],
    next = rest[ni];
  const lo = prev ? num(prev.ord) : next ? num(next.ord) - blk.length - 1 : 0,
    hi = next ? num(next.ord) : lo + blk.length + 1,
    st = (hi - lo) / (blk.length + 1);
  const nw = new Map(blk.map((x, i) => [x.id, lo + st * (i + 1)]));
  const nConf = m => {
      let n = 0;
      m.forEach(v => {
        if (v.conflict) n++;
      });
      return n;
    },
    before = nConf(times),
    keep = new Map(blk.map(x => [x.id, x]));
  blk.forEach(x =>
    items.set(x.id, { ...x, ord: nw.get(x.id), ...(x.id === d.id ? { endOrd: nw.get(blk[blk.length - 1].id) } : {}) })
  );
  const after = resolveTimes();
  keep.forEach((v, k) => items.set(k, v));
  if (nConf(after) > before) {
    toast('Das passt nicht zur Zeit der Nachbarn – erst die Zeit anpassen.', 4500, true);
    return false;
  }
  begin();
  blk.forEach(x => patch(x.id, { ord: nw.get(x.id) }));
  if (s0.endOrd != null) patch(d.id, { endOrd: nw.get(blk[blk.length - 1].id) });
  commit();
  return true;
}
function moveDrag(e) {
  const p = toWorld(e.clientX, e.clientY);
  if (drag.blk) {
    placeBlock(p);
    drag.dl.hidden = true;
    cancelAnimationFrame(drag.rq);
    drag.rq = requestAnimationFrame(() => {
      relayout();
      ghostRef();
    });
    return;
  }
  if (!drag.live && !drag.sec) {
    placeGap(p);
    drag.dl.hidden = true;
    cancelAnimationFrame(drag.rq);
    drag.rq = requestAnimationFrame(() => {
      relayout();
      dragPreview(p);
      ghostRef();
    });
    return;
  }
  if (!drag.live) {
    cancelAnimationFrame(drag.rq);
    drag.rq = requestAnimationFrame(() => dragPreview(p));
  }
  if (drag.live) {
    drag.el.style.left = p.x - drag.dx + 'px';
    drag.el.style.top = p.y - drag.dy + 'px';
    cancelAnimationFrame(dragRq);
    dragRq = requestAnimationFrame(() => {
      renderLines();
      if (!cmtBusy()) renderComments();
    });
  } else {
    drag.gh.classList.add('snap');
  }
  if (inFlowX(p.x, drag.sec)) {
    const o = ordAtY(p.y, drag.id),
      ds = drag.sec ? {} : dropSec(p.y, drag.id);
    let y;
    {
      const f = flowItems().map(x => x.id),
        i = f.indexOf(drag.id),
        it0 = items.get(drag.id),
        same =
          o.ord > num((items.get(f[i - 1]) || {}).ord ?? -1e9) &&
          o.ord < num((items.get(f[i + 1]) || {}).ord ?? 1e9) &&
          !ds.below &&
          !ds.above &&
          (dropSec(wrect(drag.el).y + wrect(drag.el).h / 2, drag.id).sec || null) === (ds.sec || null);
      if (same) {
        drag.dl.hidden = true;
        drag.gh.style.visibility = 'hidden';
        return;
      }
    }
    if (ds.above) y = ds.above.y - 7;
    else if (ds.below) y = ds.below.y + ds.below.h + 6;
    else if (o.el) {
      const r = wrect(o.el);
      y = o.before ? r.y - 6 : r.y + r.h + 5;
      // last slot of a section: draw under its last card, not on top of the next section
      if (o.before && ds.sec && !o.el.closest(`.secw[data-sec="${CSS.escape(ds.sec)}"]`)) {
        const cs = [...world.querySelectorAll(`.secw[data-sec="${CSS.escape(ds.sec)}"] .it`)].filter(
          x => x.dataset.id !== drag.id && x.dataset.id !== ds.sec
        );
        const l = cs[cs.length - 1];
        if (l) {
          const lr = wrect(l);
          y = lr.y + lr.h + 5;
        }
      }
    } else y = FY;
    Object.assign(drag.dl.style, { left: FX + 'px', width: FW + 'px', top: y + 'px' });
    drag.dl.hidden = false;
    if (!drag.live) {
      drag.gh.style.visibility = 'visible';
      drag.gh.style.top = y + 2 + 'px';
    }
  } else drag.dl.hidden = true;
}
function endSecDrag(sd, p) {
  const s0 = items.get(sd.id);
  if (!s0) return;
  const f = flowItems(),
    si = f.findIndex(x => x.id === sd.id);
  if (sd.w === 'bot') {
    const nextSec = f.slice(si + 1).find(x => x.role === 'abschnitt');
    const cands = f.slice(si + 1).filter(x => !nextSec || num(x.ord) < num(nextSec.ord));
    let end = num(s0.ord);
    for (const x of cands) {
      const el = world.querySelector(`.it[data-id="${CSS.escape(x.id)}"]`);
      if (!el) continue;
      const r = wrect(el);
      if (r.y + r.h / 2 < p.y) end = num(x.ord);
      else break;
    }
    // stretching a point over cards makes it a range; pulling a range back onto itself makes it a point again
    if (s0.role === 'zeitpunkt') {
      if (end > num(s0.ord)) {
        begin();
        bump(sd.id, { role: 'abschnitt' });
        patch(sd.id, { endOrd: end });
        commit();
      }
    } else if (end <= num(s0.ord)) {
      begin();
      bump(sd.id, { role: 'zeitpunkt' });
      patch(sd.id, { endOrd: null });
      commit();
    } else patch(sd.id, { endOrd: end });
  } else {
    const o = ordAtY(p.y, sd.id).ord,
      end = s0.endOrd;
    {
      const nC = m => {
          let n = 0;
          m.forEach(v => {
            if (v.conflict) n++;
          });
          return n;
        },
        after = simTimes(sd.id, o);
      if (nC(after) > nC(times)) {
        toast('Das passt nicht zur Zeit der Nachbarn – erst die Zeit anpassen.', 4500, true);
        render();
        return;
      }
    }
    patch(sd.id, { ord: o, endOrd: end != null && o > num(end) ? o : (end ?? null) });
  }
  render();
}
function endDrag(e) {
  const d = drag;
  drag = null;
  cancelAnimationFrame(d.rq);
  railPrev = null;
  d.gh.remove();
  d.dl.remove();
  if (d.ph) d.ph.remove();
  if (d.og) d.og.remove();
  {
    const g = $('#dgr');
    if (g) g.remove();
  }
  d.el.style.display = '';
  d.el.classList.remove('dragsrc', 'moving');
  if (!moved) {
    sel = d.id;
    render();
    return;
  }
  if (d.blk) {
    dropBlock(d);
    pending = true;
    render();
    return;
  }
  if (!d.sec && !d.live) {
    if (!d.tgt) {
      render();
      return;
    }
    const ord = d.tgt.ord,
      it = items.get(d.id);
    if (!it) return;
    {
      const nConf = m => {
          let n = 0;
          m.forEach(v => {
            if (v.conflict) n++;
          });
          return n;
        },
        before = nConf(times),
        keep = it;
      items.set(d.id, { ...keep, ord });
      const after = resolveTimes(),
        c = after.get(d.id);
      items.set(d.id, keep);
      if (nConf(after) > before || (c && c.conflict)) {
        toast('Das passt nicht zur Zeit der Nachbarn – erst die Zeit anpassen.', 4500, true);
        render();
        return;
      }
    }
    begin();
    patch(d.id, { mode: 'flow', ord });
    fitSection(d.id, ord, d.tgt.sec);
    commit();
    pending = true;
    render();
    return;
  }
  const p = toWorld(e.clientX, e.clientY),
    it = items.get(d.id);
  if (!it) return;
  if (inFlowX(p.x, d.sec)) {
    const ord = ordAtY(p.y, d.id).ord;
    {
      const nConf = m => {
          let n = 0;
          m.forEach(v => {
            if (v.conflict) n++;
          });
          return n;
        },
        before = nConf(times),
        keep = items.get(d.id);
      items.set(d.id, { ...keep, ord });
      const after = resolveTimes(),
        c = after.get(d.id);
      items.set(d.id, keep);
      if (nConf(after) > before || (c && c.conflict)) {
        toast('Das passt nicht zur Zeit der Nachbarn – erst die Zeit anpassen.', 4500, true);
        render();
        return;
      }
    }
    begin();
    patch(d.id, { mode: 'flow', ord });
    if (!d.sec) fitSection(d.id, ord, dropSec(p.y, d.id).sec);
    else if (it.endOrd != null && ord > num(it.endOrd)) patch(d.id, { endOrd: null });
    commit();
  } else patch(d.id, { mode: 'free', x: Math.round(p.x - d.dx), y: Math.round(p.y - d.dy), w: num(it.w) || 280 });
  pending = true;
}
function cancelDrag() {
  if (drag) {
    const d = drag;
    drag = null;
    cancelAnimationFrame(d.rq);
    railPrev = null;
    d.gh.remove();
    d.dl.remove();
    if (d.ph) d.ph.remove();
    if (d.og) d.og.remove();
    {
      const g = $('#dgr');
      if (g) g.remove();
    }
    d.el.style.display = '';
    renderRail();
    relayout();
    d.el.classList.remove('dragsrc', 'moving');
    const it = items.get(d.id);
    if (d.live && it) {
      d.el.style.left = num(it.x) + 'px';
      d.el.style.top = num(it.y) + 'px';
    }
  }
  if (cmtDrag) {
    cmtDrag = null;
  }
  if (secDrag) {
    secDrag.dl.remove();
    secDrag = null;
  }
  pts.clear();
  pan = null;
  down = false;
  moved = false;
  render();
}
addEventListener(
  'mousedown',
  e => {
    if (e.button === 2 && (drag || cmtDrag || secDrag)) {
      e.preventDefault();
      cancelDrag();
    }
  },
  true
);

document.addEventListener('pointerover', e => {
  if (!hvKeep || !e.target.closest) return;
  const c = e.target.closest('#flow .it');
  if (!c || c.dataset.id !== hvKeep) {
    world.querySelectorAll('.it.hvnow').forEach(x => x.classList.remove('hvnow'));
    hvKeep = null;
  }
});
document.addEventListener('pointerover', e => {
  const r0 = e.target.closest && e.target.closest('.rio');
  if (!r0) return;
  const id = r0.dataset.rio,
    dir = r0.dataset.dir,
    hids = new Set([
      id,
      ...byType('hl')
        .filter(h => h.on === id)
        .map(h => h.id)
    ]);
  for (const r of byType('ref')) {
    if (r.kind === 'ans') continue;
    const k = dir === 'in' ? r.dst && r.dst.id : r.src && r.src.id;
    if (hids.has(k)) document.querySelectorAll(`[data-rid="${CSS.escape(r.id)}"]`).forEach(x => x.classList.add('hov'));
  }
});
