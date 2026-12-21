/* ================= render: time rail ================= */
const STEPS = [5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080];
let railAnchors = [],
  railTop = 40;
function tsAtY(y) {
  if (railAnchors.some(x => x.audio && !Number.isFinite(x.ts))) return null;
  const a = railAnchors.filter(x => Number.isFinite(x.ts) && !x.draft);
  if (!a.length || (a.length === 1 && a[0].now)) return null;
  if (y <= a[0].y) return a[0].ts;
  for (let i = 0; i < a.length - 1; i++) {
    const p = a[i],
      q = a[i + 1];
    if (y >= p.y && y <= q.y) {
      if (q.ts <= p.ts || q.y - p.y < 1) return p.ts;
      return p.ts + ((y - p.y) / (q.y - p.y)) * (q.ts - p.ts);
    }
  }
  return a[a.length - 1].ts;
}
function railCand(p) {
  const last = railAnchors[railAnchors.length - 1];
  if (p.x > FX - 14 || p.x < 0 || p.y < railTop - 10 || !last || p.y > last.y + 10) return null;
  const hit = railAnchors.find(a => a.id && Math.abs(a.y - p.y) * view.s <= 9);
  if (hit) return { id: hit.id };
  let ts = tsAtY(p.y);
  if (ts == null) return null;
  ts = Math.round(ts / 3e5) * 3e5;
  return { y: p.y, ts };
}
function createRailPoint(rc) {
  const d = new Date(rc.ts),
    id = uid();
  put(id, {
    ...newCard({ mode: 'flow', ord: ordAtY(rc.y).ord }, 'zeitpunkt'),
    when: { d: iso(d), tm: hm(d), ca: true }
  });
  return id;
}
let candEls = [];
function setCand(id) {
  candEls.forEach(e => e.classList.remove('cand'));
  candEls = [];
  if (!id) return;
  const it = items.get(id);
  if (!it) return;
  const els =
    it.type === 'meta' || it.type === 'group'
      ? [world.querySelector(`.cb[data-cmt="${CSS.escape(id)}"]`)]
      : it.type === 'hl'
        ? [...world.querySelectorAll(`.hl[data-hl~="${CSS.escape(id)}"]`)]
        : it.type === 'ref'
          ? [...world.querySelectorAll(`.rdot[data-ref="${CSS.escape(id)}"]`)]
          : [world.querySelector(`.it[data-id="${CSS.escape(id)}"]`)];
  if (it.role === 'abschnitt') {
    const w = world.querySelector(`.it[data-id="${CSS.escape(id)}"]`);
    if (w && w.parentElement.classList.contains('secw')) {
      els.length = 0;
      els.push(w.parentElement);
    }
  }
  candEls = els.filter(Boolean);
  candEls.forEach(e => e.classList.add('cand'));
}
function wrect(el) {
  const r = el.getBoundingClientRect(),
    o = world.getBoundingClientRect();
  return { x: (r.left - o.left) / view.s, y: (r.top - o.top) / view.s, w: r.width / view.s, h: r.height / view.s };
}
function audioTimeLabel(t) {
  if (Number.isFinite(t.ts)) {
    const d = new Date(t.ts);
    return hm(d) + ':' + pad2(d.getSeconds());
  }
  const seconds = Math.floor(t.relative / 1000);
  return '+' + (seconds >= 3600 ? Math.floor(seconds / 3600) + ':' + pad2(Math.floor(seconds / 60) % 60) : Math.floor(seconds / 60)) + ':' + pad2(seconds % 60);
}
function renderRail() {
  const flow = $('#flow'),
    now = flow.querySelector('.now'),
    rail = $('#rail');
  if (!now) {
    rail.innerHTML = '';
    return;
  }
  const s = view.s,
    fs = (11.5 / s).toFixed(2),
    top = 40,
    nr = wrect(now.querySelector('article[aria-label="Eingabe"]') || now),
    section = now.classList.contains('transcribing'),
    nowY = nr.y + Math.min(16, nr.h / 2),
    railEndY = nowY,
    nowTs = Date.now();
  const b = boards.find(x => x.id === cur);
  const anchors = [],
    anchorLbl = [];
  let h = `<i class="ln" style="top:${top - 40}px;height:${Math.max(0, railEndY - top + 68)}px;-webkit-mask:linear-gradient(transparent,#000 22px,#000 calc(100% - 22px),transparent);mask:linear-gradient(transparent,#000 22px,#000 calc(100% - 22px),transparent)"></i>`;
  let slot = null, firstAudio = true;
  flow.querySelectorAll('.it').forEach(el => {
    const it = items.get(el.dataset.id);
    if (!it) return;
    const dp = railPrev && railPrev.id === el.dataset.id && drag;
    const r = wrect(dp ? drag.gh : el);
    const T = railPrev ? railPrev.tm : times,
      bad = railPrev && railPrev.bad.has(el.dataset.id) ? ' bad' : '',
      dg = dp ? ' drg' : '';
    const sec = it.role === 'abschnitt',
      mk = sec || it.role === 'zeitpunkt',
      y = sec ? r.y + 16 : mk ? r.y + 14 : r.y + Math.min(16, r.h / 2),
      t = T.get(el.dataset.id);
    if (t && (!it.draft || t.audio)) anchors.push({ y, ts: t.ts, audio: t.audio, draft: it.draft, mk, id: el.dataset.id });
    if (it.draft && !t?.audio) return;
    const ccol =
      (it.role === 'zeitpunkt' || it.role === 'abschnitt') && colorOf(it)
        ? shade(colorOf(it), 0.3)
        : mk
          ? ''
          : pc(ab(it.by));
    if (mk || (t && !fixedConversationTime(it) && it.when && (it.when.tm || it.when.d) && !it.when.src)) {
      const tx = sec && el.closest('.secw') ? wrect(el.closest('.secw')).x : r.x,
        x0 = mk ? 92 : 90;
      h += `<i class="rcon" data-lk="${esc(el.dataset.id)}" style="top:${y}px;left:${x0}px;width:${Math.max(0, tx - x0)}px${ccol ? ';--cc:' + ccol : ''}"></i>`;
    }
    // nearly every card has a time from the recording: show one only where a new five minutes begin
    let show = true;
    if (t?.audio) {
      const key = t.input + ':' + Math.floor((Number.isFinite(t.ts) ? t.ts : t.relative) / 1000);
      show = slot !== key;
      slot = key;
    } else if (t && !mk && it.when && it.when.src) {
      show = Math.floor(t.ts / 3e5) !== slot;
      slot = Math.floor(t.ts / 3e5);
    }
    if (show && (t || mk))
      h += `<i class="rd ${mk ? 'm' : t && !t.auto ? 't' : ''}${t && (t.approx || t.auto) ? ' ap' : ''}${bad}" data-lk="${esc(el.dataset.id)}" style="top:${y}px${ccol && !bad ? ';border-color:' + ccol : ''}" title="${t ? esc(t.audio ? audioTimeLabel(t) : fmtTs(t.ts)) : ''}"></i>`;
    if (sec && num(it.dur) > 0 && Number.isFinite(t?.ts)) {
      const se = el.closest('.secw'),
        sr = se ? wrect(se) : null;
      if (sr) {
        const ey = sr.y + sr.h - 14;
        h += `<i class="rd m end" style="top:${ey}px"></i>`;
        anchorLbl.push({
          y: ey,
          pri: 6,
          html: `<span class="tl a${t.approx ? ' ap' : ''}" style="top:${ey}px;font-size:${fs}px">${t.approx ? '~' : ''}${hm(new Date(t.ts + num(it.dur) * 6e4))}</span>`
        });
      }
    }
    if (show && t && !(t.approx && !(it.when && it.when.tm))) {
      const firstMark = t.audio && firstAudio;
      if (t.audio) firstAudio = false;
      anchorLbl.push({
        y,
        pri: bad ? 10 : dg ? 8.5 : firstMark ? 6.5 : it.role === 'zeitpunkt' ? 7 : sec ? 6 : t.auto ? 3 : 5,
        html: `<span class="tl ${it.role === 'zeitpunkt' ? 'm' : sec ? 'a' : 'c'}${t.approx || t.auto ? ' ap' : ''}${bad}${dg}" style="top:${y}px;font-size:${fs}px">${t.approx && !t.auto ? '~' : ''}${t.audio ? audioTimeLabel(t) : hm(new Date(t.ts))}</span>`
      });
    }
  });
  anchors.push({ y: nowY, ts: nowTs, now: true });
  if (railPrev || section) anchors.sort((a, b) => a.y - b.y);
  railAnchors = anchors;
  railTop = top;
  const labels = [],
    chips = [];
  // a date chip sits just above the first entry of each new day
  {
    let pd = null;
    for (const a of anchors) {
      if (!Number.isFinite(a.ts) || a.now) continue;
      const d = dayStart(a.ts);
      if (pd != null && d !== pd) chips.push({ y: a.y - 20 / s, d });
      pd = d;
    }
  }
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i],
      c = anchors[i + 1];
    if (!Number.isFinite(a.ts) || !Number.isFinite(c.ts) || a.audio || c.audio || a.draft || c.draft || !(c.ts > a.ts) || c.y - a.y < 4) continue;
    const span = (c.ts - a.ts) / 6e4,
      px = (c.y - a.y) * s,
      step = STEPS.find(x => x >= (64 * span) / px);
    // date chips at every midnight inside this segment, independent of step
    if (!step || step >= 1440) continue;
    const d = new Date(a.ts);
    d.setSeconds(0, 0);
    const mins = d.getHours() * 60 + d.getMinutes();
    d.setHours(0, 0, 0, 0);
    d.setMinutes(Math.floor(mins / step) * step + step);
    for (let n = 0; d.getTime() < c.ts && n < 300; n++) {
      const t = d.getTime(),
        y = a.y + ((t - a.ts) / (c.ts - a.ts)) * (c.y - a.y);
      if (d.getHours() || d.getMinutes()) {
        const full = d.getMinutes() === 0;
        labels.push({
          y,
          pri: full ? 2 : 1,
          html: `<i class="tk" style="top:${y}px"></i><span class="tl ${full ? 'h' : ''}" style="top:${y}px;font-size:${fs}px">${hm(d)}</span>`
        });
      }
      d.setMinutes(d.getMinutes() + step);
    }
  }
  // first date: board date, else the day of the first timed card
  const first = anchors.find(a => !a.now && Number.isFinite(a.ts)),
    bd = parseD(b && b.date);
  const topDay = first ? dayStart(Math.min(...anchors.filter(x => !x.now && Number.isFinite(x.ts)).map(x => x.ts))) : bd;
  const topTxt = topDay != null ? dayLbl(new Date(topDay)) : '';
  h += `<button class="dchip top" data-act="bdate" style="top:${top - 14}px;font-size:${fs}px" title="Startdatum des Boards${bd != null ? '' : ' festlegen'}" aria-label="Startdatum festlegen">${topTxt ? esc(topTxt) : ic('cal')}</button>`;
  chips.forEach(c => {
    labels.push({
      y: c.y,
      pri: 9,
      html: `<span class="dchip" style="top:${c.y}px;font-size:${fs}px">${esc(dayLbl(new Date(c.d)))}</span>`
    });
  });
  anchorLbl.forEach(l => labels.push(l));
  labels.push({ y: nowY, pri: section ? 11 : 8, html: `<span class="tl n" style="top:${nowY}px;font-size:${fs}px">Jetzt</span>` });
  if (section) {
    h += `<i class="rcon now-link" style="top:${nowY}px;left:92px;width:${Math.max(0, nr.x - 92)}px"></i>`;
  }
  h += `<i class="rd rn${section ? ' m' : ''}" style="top:${nowY}px" title="${esc(fmtTs(nowTs))}"></i>`;
  // dates, now, time points and sections always count; card times and ticks only as loose orientation
  const keep = [],
    gap = 16 / s,
    loose = 56 / s;
  labels
    .sort((x, y) => y.pri - x.pri)
    .forEach(l => {
      const g = l.pri >= 6 ? gap : loose;
      if (l.y >= top + gap && keep.every(k => Math.abs(k.y - l.y) >= (k.pri >= 6 && l.pri >= 6 ? gap : g))) keep.push(l);
    });
  rail.innerHTML = h + keep.map(l => l.html).join('');
}

