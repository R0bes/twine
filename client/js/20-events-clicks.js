/* ================= events: clicks ================= */
document.addEventListener('pointerdown', e => {
  if (roleOpen && !e.target.closest('.picker,[data-act="roles"],[data-artopen]')) {
    roleOpen = false;
    const pk = $('#flow .picker');
    if (pk) pk.remove();
  }
});
document.addEventListener(
  'pointerdown',
  e => {
    down = true;
    {
      const S = getSelection();
      if (S && !S.isCollapsed && !e.target.closest('.ce,.tx,input,textarea,#selbar,[contenteditable]'))
        S.removeAllRanges();
    }
    if (!e.target.closest('#pop,[data-act="focusm"],[data-act="refm"]')) $('#pop').hidden = true;
    if (!e.target.closest('#bbox') && !$('#bmenu').hidden) {
      $('#bmenu').hidden = true;
      renderTop();
    }
    if (!e.target.closest('#cfg,.pp') && !$('#cfg').hidden) $('#cfg').hidden = true;
  },
  true
);
document.addEventListener('click', e => {
  const tb = e.target.closest('[data-tool]');
  if (tb) {
    setTool(tb.dataset.tool);
    return;
  }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  {
    const sg = b.closest('.swg');
    if (sg && !sg.classList.contains('open') && sg.querySelector('.on')) {
      sg.classList.add('open');
      return;
    }
  }
  const a = b.dataset.act,
    it = sel ? items.get(sel) : null;
  if (confirmDel && a !== 'del' && a !== 'bdel') confirmDel = null;
  if (a !== 'bmenu' && !b.closest('#bmenu')) $('#bmenu').hidden = true;
  switch (a) {
    case 'focusm': {
      const pop = $('#pop');
      if (!pop.hidden && pop.dataset.kind === 'focus') {
        pop.hidden = true;
        break;
      }
      openFocusMenu(b.getBoundingClientRect());
      break;
    }
    case 'focus': {
      const k = b.dataset.v;
      if (!k) focusF.clear();
      else if (focusF.has(k)) focusF.delete(k);
      else focusF.add(k);
      render();
      openFocusMenu($('[data-act="focusm"]').getBoundingClientRect());
      break;
    }
    case 'roles': {
      const m = b.dataset.m || 'role';
      roleOpen = roleOpen === m ? false : m;
      render();
      break;
    }
    case 'when': {
      if (!(me && sel)) break;
      const f = b.dataset.f,
        id = sel;
      if (f === 'd')
        openCal('', false, (v, ap) => {
          if (!v) return;
          sel = id;
          setWhen({ d: v, cad: ap });
          setTimeout(safeRender, 0);
        });
      else
        openClock(
          hm(new Date()),
          false,
          (v, ap) => {
            if (!v) return;
            sel = id;
            setWhen({ tm: v, ca: ap });
            setTimeout(safeRender, 0);
          },
          false
        );
      break;
    }
    case 'cmopen':
      cmOpen = true;
      focusEd = 'cm';
      render();
      break;
    case 'bmenu':
      $('#bmenu').hidden = !$('#bmenu').hidden;
      renderTop();
      break;
    case 'bgo':
      $('#bmenu').hidden = true;
      goBoard(b.dataset.id);
      break;
    case 'unans': {
      const rid = b.dataset.id,
        r0 = items.get(rid);
      if (r0) {
        const tid = r0.dst && r0.dst.id;
        cascadeDelete(rid);
        const tg = items.get(tid);
        if (tg && AUTOK.includes(tg.role) && !byType('ref').some(x => x.kind === 'ans' && x.dst && x.dst.id === tid))
          patch(tid, { role: '' });
        render();
      }
      break;
    }
    case 'me':
      if (me === b.dataset.v) {
        $('#cfg').hidden = !$('#cfg').hidden;
      } else if (devMode()) {
        me = b.dataset.v;
        lsS('tw-me', me);
        $('#cfg').hidden = true;
        room && room.presence({ p: me }).catch(() => {});
        render();
      }
      break;
    case 'bnew':
      $('#bmenu').hidden = true;
      newBoard();
      break;
    case 'bren': {
      renaming = b.dataset.id;
      renderTop();
      const t = $('#blist .bren');
      t.focus();
      t.select();
      break;
    }
    case 'bdel':
      if (confirmDel === 'board:' + b.dataset.id) delBoard(b.dataset.id);
      else confirmDel = 'board:' + b.dataset.id;
      renderTop();
      break;
    case 'bdate': {
      const bd = boards.find(x => x.id === cur);
      const r = b.getBoundingClientRect(),
        pop = $('#pop');
      pop.innerHTML = `<div class="wrow" style="margin:4px 6px">${ic('cal')}<input type="date" id="bdin" data-key="bdin" value="${esc((bd && bd.date) || '')}" aria-label="Startdatum des Boards">${btn('bdclr', 'x', 'Startdatum entfernen')}</div>`;
      pop.hidden = false;
      pop.style.left = Math.max(8, r.left) + 'px';
      pop.style.top = r.bottom + 6 + 'px';
      break;
    }
    case 'bdclr':
      if (cur) w(db.doc('boards/' + cur).update({ date: '' }));
      $('#pop').hidden = true;
      break;
    case 'agp': {
      const m = b.dataset.m || showAgp;
      showAgp = showAgp === m ? false : m;
      render();
      break;
    }
    case 'zin':
      zoomAt(innerWidth / 2, innerHeight / 2, 1.2);
      break;
    case 'zout':
      zoomAt(innerWidth / 2, innerHeight / 2, 1 / 1.2);
      break;
    case 'z100': {
      const r0 = vp.getBoundingClientRect(),
        cx = r0.width / 2,
        cy = r0.height / 2,
        ns = 1;
      animateTo({ s: ns, x: cx - ((cx - view.x) * ns) / view.s, y: cy - ((cy - view.y) * ns) / view.s });
      break;
    }
    case 'fit':
      fit();
      break;
    case 'thopen': {
      thOpen = thOpen === b.dataset.k ? null : b.dataset.k;
      document.querySelectorAll('#cfg .pal').forEach(x => {
        if (x.dataset.pal !== 'th') x.hidden = true;
      });
      applyTheme();
      break;
    }
    case 'thcol': {
      if (thOpen) {
        theme[thOpen] = b.dataset.c === THC[thOpen][0] ? undefined : b.dataset.c;
        lsS('tw-theme', JSON.stringify(theme));
        applyTheme();
        if (db) w(db.doc('meta/theme').set({ acc: theme.acc || '', neu: theme.neu || '' }));
        render();
      }
      break;
    }
    case 'palopen': {
      thOpen = null;
      applyTheme();
      const pl = document.querySelector(`[data-pal="${b.dataset.p}"]`);
      const open = pl.hidden;
      document.querySelectorAll('#cfg .pal').forEach(x => (x.hidden = true));
      pl.hidden = !open;
      renderTop();
      break;
    }
    case 'pcol': {
      if (!db) break;
      const np = clone(people);
      np[b.dataset.p].c = b.dataset.c;
      w(db.doc('meta/people').set(np));
      break;
    }
    case 'pan':
      panMode = !panMode;
      applyPanMode();
      break;
    case 'mini':
      showMini = !showMini;
      lsS('tw-mini', showMini ? '1' : '0');
      drawMini();
      break;
    case 'undo':
      doUndo();
      break;
    case 'redo':
      doRedo();
      break;
    case 'refs':
      showRefs = !showRefs;
      render();
      break;
    case 'refm': {
      const pop = $('#pop');
      if (!pop.hidden && pop.dataset.kind === 'refs') {
        pop.hidden = true;
        break;
      }
      openRefMenu(b.getBoundingClientRect());
      break;
    }
    case 'refall': {
      Object.assign(refShow, RDEF);
      saveRefShow();
      render();
      openRefMenu($('[data-act="refm"]').getBoundingClientRect());
      break;
    }
    case 'refopt': {
      const k = b.dataset.v;
      refShow[k] = !refShow[k];
      saveRefShow();
      render();
      openRefMenu($('[data-act="refm"]').getBoundingClientRect());
      break;
    }
    case 'ins': {
      clearTimeout(insT);
      document.querySelectorAll('.ins.open').forEach(x => x.classList.remove('open'));
      b.closest('.ins').classList.add('open');
      const z = b.closest('.ins');
      pendingIns = { a: z.dataset.a, b: z.dataset.b, sec: z.dataset.sec || null, close: z.dataset.close || null };
      const r = b.getBoundingClientRect(),
        pop = $('#pop');
      pop.innerHTML = Object.entries(KINDS)
        .filter(([k]) => !AUTOK.includes(k) && k !== 'abschnitt')
        .map(
          ([k, [n, i]]) =>
            `<button data-act="insT" data-k="${k || 'card'}" title="${n}" aria-label="${n}" style="color:${AK[k]}">${ic(i)}</button>`
        )
        .join('');
      pop.hidden = false;
      pop.dataset.kind = 'ins';
      pop.style.left = Math.min(innerWidth - 270, r.left) + 'px';
      pop.style.top = r.bottom + 6 + 'px';
      break;
    }
    case 'insT': {
      $('#pop').hidden = true;
      const pi = pendingIns;
      pendingIns = null;
      if (!pi || !needMe()) break;
      const ord = ordBetween(pi.a, pi.b),
        k = b.dataset.k;
      if (k !== 'abschnitt') fitSection(null, ord, pi.sec || null);
      create(k, { mode: 'flow', ord });
      break;
    }
    case 'compq': {
      const c = $('#comp');
      if (c && c.value.trim()) {
        const v = c.value;
        c.value = '';
        const id = appendCard(v, 'frage');
        if (id) {
          sel = id;
          fresh.add(id);
          focusEd = 'ptitle';
        }
        render();
      } else toast('Erst Text schreiben');
      break;
    }
    case 'close':
      sel = null;
      render();
      break;
    case 'edit':
      editingId = sel;
      focusEd = 'ed:' + sel;
      render();
      break;
    case 'acc': {
      const id = b.dataset.id || sel;
      if (needMe()) {
        toggleAccept(id);
        render();
      }
      break;
    }
    case 'accans': {
      const rid = b.dataset.id,
        r = items.get(rid);
      if (r && me) {
        begin();
        if (!accepted(r, me)) patch(rid, { acc: { [me]: r.v || 1 } });
        const t = items.get(r.dst.id);
        if (t && !accepted(t, me)) patch(r.dst.id, { acc: { [me]: t.v || 1 } });
        commit();
        render();
      }
      break;
    }
    case 'revert': {
      if (!it || !me) break;
      const x = num(b.dataset.v) || num(it.acc && it.acc[me]),
        base = versionOf(it, x);
      if (base) {
        const f = {};
        if (it.type === 'ref') f.label = base.label || '';
        else {
          f.title = base.title || '';
          f.text = base.text || '';
          f.when = clone(base.when || { d: '', tm: '', ca: false });
          f.role = base.role || '';
          if (base.by) f.by = base.by;
        }
        bump(sel, f);
        // the other side had agreed to exactly this content: keep their agreement
        const o = other(me),
          nw = items.get(sel);
        if (o && nw && num(it.acc && it.acc[o]) === x) patch(sel, { acc: { [o]: nw.v || 1 } });
        render();
      }
      break;
    }
    case 'art': {
      if (!(it && me)) break;
      const r = b.dataset.r;
      if ((kindOf(it) === r && (it.role || '') === r) || (r === 'zeitpunkt' && it.role === 'abschnitt')) {
        render();
        break;
      }
      const f = { role: r };
      if (r === 'abschnitt' && it.mode === 'free') {
        f.mode = 'flow';
        f.ord = ordAtY(num(it.y)).ord;
      }
      bump(sel, f);
      render();
      break;
    }
    case 'spk': {
      if (!(it && me)) break;
      const v = b.dataset.v;
      if (ab(it.by) === v) {
        render();
        break;
      }
      bump(sel, { by: v, wb: it.wb || it.by });
      render();
      break;
    }
    case 'flag': {
      if (!(it && me)) break;
      const k = b.dataset.v,
        fl = flagsOf(it),
        n = fl.includes(k) ? fl.filter(x => x !== k) : [...fl, k],
        f = { flags: n };
      patch(sel, f);
      render();
      break;
    }
    case 'ca': {
      const f = b.dataset.f || 'ca';
      if (it) setWhen({ [f]: !(it.when && it.when[f]) });
      render();
      break;
    }
    case 'spkt': {
      spk = spk && spk !== me ? null : me === 'a' ? 'b' : 'a';
      render();
      setTimeout(() => {
        const c = $('#comp');
        c && c.focus();
      }, 0);
      break;
    }
    case 'rdel': {
      const id = b.dataset.id;
      if (items.has(id)) {
        requestDelete(id);
        render();
      }
      break;
    }
    case 'redit': {
      if (it && it.type === 'ref' && me) {
        refEdit = sel;
        pillOpen = null;
        render();
      }
      break;
    }
    case 'wdel': {
      const f = b.dataset.f;
      setWhen(f === 'd' ? { d: '', cad: false } : { tm: '', ca: false });
      render();
      break;
    }
    case 'cal':
      if (me && sel) {
        const id = sel,
          w0 = (items.get(id) || {}).when || {};
        openCal(b.dataset.v || '', !!w0.cad, (v, ap) => {
          if (sel !== id) sel = id;
          setWhen(v ? { d: v, cad: ap } : { d: '', cad: false });
          setTimeout(safeRender, 0);
        });
      }
      break;
    case 'wclr':
      setWhen({ d: '', tm: '', ca: false, cad: false });
      whenOpen = {};
      render();
      break;
    case 'answer':
      if (answersOf(b.dataset.id || sel).length) {
        toast('Die Frage hat schon eine Antwort.');
        break;
      }
      newAnswer(b.dataset.id || sel);
      break;
    case 'linkans':
      if (answersOf(b.dataset.id || sel).length) {
        toast('Die Frage hat schon eine Antwort.');
        break;
      }
      sel = b.dataset.id || sel;
      startLink(sel, 'ans');
      break;
    case 'detach':
      if (it) {
        const el = world.querySelector(`.it[data-id="${CSS.escape(sel)}"]`);
        const r = el ? wrect(el) : { y: 100 };
        patch(sel, { mode: 'free', x: FX + FW + 260, y: r.y, w: num(it.w) || 280 });
        render();
      }
      break;
    case 'toflow': {
      const f = flowItems();
      patch(sel, { mode: 'flow', ord: f.length ? num(f[f.length - 1].ord) + 1 : 1 });
      render();
      break;
    }
    case 'rawedit':
      rawEdit = sel;
      focusEd = 'ce:' + sel;
      render();
      break;
    case 'mic':
      stt.on ? stopRec() : startRec();
      break;
    case 'clock':
      if (me && sel) {
        const id = sel,
          w0 = (items.get(id) || {}).when || {};
        openClock(
          b.dataset.v || hm(new Date()),
          !!w0.ca,
          (v, ap) => {
            if (sel !== id) sel = id;
            setWhen(v ? { tm: v, ca: ap } : { tm: '', ca: false });
            setTimeout(safeRender, 0);
          },
          !!w0.tm
        );
      }
      break;
    case 'histo':
      histOpen = histOpen === sel ? null : sel;
      render();
      break;
    case 'link': {
      const s0 = sel;
      if ((items.get(s0) || {}).type === 'ref') sel = null;
      startLink(s0);
      break;
    }
    case 'vreset':
      if (sel && me) {
        begin();
        patch(sel, { via: null, vias: null, bend: null, t0: null, t1: null, pt: null, bz: null });
        commit();
        render();
      }
      break;
    case 'swapdir':
      if (it && it.type === 'ref') {
        bump(sel, { src: it.dst, dst: it.src });
        render();
      }
      break;
    case 'rcol':
    case 'hcol':
      patch(sel, { c: +b.dataset.c });
      render();
      break;
    case 'del': {
      const it2 = items.get(sel);
      if (it2 && (it2.type === 'hl' ? ab(it2.by) === me : true)) {
        requestDelete(sel);
        render();
      }
      break;
    }
    case 'delok': {
      const id = b.dataset.id;
      if (items.has(id)) {
        cascadeDelete(id);
        render();
      }
      break;
    }
    case 'delno': {
      const id = b.dataset.id;
      if (items.has(id)) {
        patch(id, { del: null });
        render();
      }
      break;
    }
    case 'color':
      if (roleOpen !== 'art') roleOpen = false;
      if (it && me) {
        patch(sel, { color: b.dataset.v });
        render();
      }
      break;
    case 'go': {
      const id = b.dataset.id;
      if (id && items.has(id)) {
        sel = id;
        render();
        center(id);
      }
      break;
    }
    case 'csend':
      sendComment();
      break;
    case 'cack': {
      const c = items.get(b.dataset.id);
      if (c && me) {
        patch(b.dataset.id, { ack: { [me]: isObj(c.ack) && c.ack[me] ? 0 : Date.now() } });
        render();
      }
      break;
    }
    case 'creply':
      cmOpen = 'reply';
      focusEd = 'cm';
      render();
      break;
    case 'cback':
      patch(b.dataset.id, { px: null, py: null });
      render();
      break;
    case 'cdel': {
      const c = items.get(b.dataset.id);
      if (c && ab(c.by) === me) {
        cascadeDelete(b.dataset.id);
        render();
      }
      break;
    }
    case 'fmt':
      if (lastSel) {
        const id = lastSel.id,
          host = items.get(id);
        if (host && me) {
          const ce = world.querySelector(`.ce[data-tx="${CSS.escape(id)}"]`);
          if (ce) {
            const v = ceText(ce);
            if (v !== (host.text || '')) saveEdit(id, v);
          }
          const it2 = items.get(id),
            k = b.dataset.k,
            L = (Array.isArray(it2.fmt) ? it2.fmt : []).slice(),
            ov = L.filter(f => f.k === k && f.s < lastSel.e && f.e > lastSel.s);
          const nl = ov.length
            ? L.filter(f => !ov.includes(f))
            : [...L, { k, s: lastSel.s, e: lastSel.e, quote: lastSel.q }];
          patch(id, { fmt: nl });
          getSelection().removeAllRanges();
          $('#selbar').hidden = true;
          render();
        }
      }
      break;
    case 'hlc':
      if (lastSel && linkFrom && !linkKind) {
        linkToNewHl(+b.dataset.c);
        break;
      }
      if (lastSel) {
        const hid = makeHl(lastSel, +b.dataset.c);
        if (hid) sel = hid;
      }
      render();
      break;
    case 'hll':
      if (lastSel && linkFrom && !linkKind) {
        const src = items.get(linkFrom);
        linkToNewHl(src && src.type === 'hl' ? num(src.c) : 0);
        break;
      }
      if (lastSel) {
        const id = makeHl(lastSel, 0);
        if (id) {
          sel = id;
          hlMerge = id;
          startLink(id);
        }
      }
      break;
  }
});
function openRefMenu(r0) {
  const pop = $('#pop'),
    row = (k, t) =>
      `<button data-act="refopt" data-v="${k}" aria-pressed="${!!refShow[k]}"><i class="chk">${refShow[k] ? ic('check') : ''}</i>${t}</button>`;
  pop.innerHTML = `<div class="menu"><button data-act="refall" aria-pressed="${!refFiltered()}"><i class="chk">${refFiltered() ? '' : ic('check')}</i>Alles anzeigen</button><hr>${row('fc', 'Von Karten')}${row('tc', 'Zu Karten')}<hr>${row('fh', 'Von Markierungen')}${row('th', 'Zu Markierungen')}<hr>${row('sel', 'Nur bei Auswahl')}<hr><div class="ralpha"><span class="dim">Deckkraft</span><input type="range" min="15" max="100" value="${Math.round(num(refShow.al) * 100)}" data-ga="al" aria-label="Deckkraft"></div><div class="ralpha"><span class="dim">über Karten</span><input type="range" min="0" max="100" value="${Math.round(num(refShow.ali) * 100)}" data-ga="ali" aria-label="Deckkraft über Karten"></div></div>`;
  pop.dataset.kind = 'refs';
  pop.hidden = false;
  pop.style.left = r0.right + 10 + 'px';
  pop.style.top = Math.max(8, r0.top - 4) + 'px';
}
function openFocusMenu(r0) {
  const pop = $('#pop'),
    F = FILTERS(),
    row = k =>
      `<button data-act="focus" data-v="${k}" aria-pressed="${focusF.has(k)}"><i class="chk">${focusF.has(k) ? ic('check') : ''}</i>${k === 'a' || k === 'b' ? `<i class="pdot" style="--pc:${pc(k)}"></i>` : ''}${esc(F[k])}<span class="fc">${cnt(k)}</span></button>`;
  const cnt = k => {
    const keep = new Set([...focusF].filter(x => FGROUP[x] !== FGROUP[k]));
    keep.add(k);
    const old = focusF;
    focusF = keep;
    const n = [...items].filter(([id, v]) => v.type === 'card' && matchF({ id, ...v })).length;
    focusF = old;
    return n;
  };
  pop.innerHTML = `<div class="menu"><button data-act="focus" data-v="" aria-pressed="${!focusF.size}"><i class="chk">${focusF.size ? '' : ic('check')}</i>Alles zeigen</button><hr>${['todo', 'open', 'fragen', 'regeln', 'merken'].map(row).join('')}<hr>${['a', 'b'].map(row).join('')}</div>`;
  pop.dataset.kind = 'focus';
  pop.hidden = false;
  pop.style.left = r0.right + 10 + 'px';
  pop.style.top = Math.max(8, r0.top - 4) + 'px';
}
function sendComment() {
  const t = document.querySelector('[data-key="cm"]');
  if (!t || !me) return;
  const v = t.value.trim();
  if (!v) return;
  t.value = '';
  cmOpen = false;
  put(uid(), { type: 'cmt', bid: cur, on: t.dataset.cm, by: me, text: v, ts: Date.now() });
  render();
}
