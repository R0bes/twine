/* ================= events: inputs ================= */
function commitField(t) {
  const it = items.get(sel);
  if (!it || !me) return;
  if (t.dataset.du) {
    const m = /^(\d+)(?::(\d{1,2}))?$/.exec(t.value.trim()),
      v = m ? (m[2] != null ? +m[1] * 60 + +m[2] : +m[1] * 60) : 0;
    if (num(it.dur) !== v) {
      bump(sel, { dur: v || null });
      setTimeout(safeRender, 0);
    }
    return;
  }
  if (t.dataset.wf) {
    const w = it.when || {};
    if (t.dataset.guess && t.value === t.dataset.guess) return;
    if ((w[t.dataset.wf] || '') !== t.value) {
      setWhen({ [t.dataset.wf]: t.value });
      setTimeout(safeRender, 0);
    }
    return;
  }
  const f = t.dataset.pf,
    v = t.value.trim();
  if ((it[f] || '') !== v) {
    bump(sel, { [f]: v });
    setTimeout(safeRender, 0);
  }
}
document.addEventListener('focusout', e => {
  if (rendering) return;
  const t = e.target;
  if (t.dataset && (t.dataset.pf || t.dataset.wf || t.dataset.du) && t.isConnected) commitField(t);
  if (t.dataset && t.dataset.ed) {
    const id = t.dataset.ed,
      v = t.value;
    setTimeout(() => {
      if (editingId === id) saveEdit(id, v);
    }, 0);
  }
  if (t.classList && t.classList.contains('ce') && t.dataset.tx) {
    const id = t.dataset.tx,
      v = ceText(t);
    setTimeout(() => {
      saveEdit(id, v);
      flush();
    }, 0);
  }
  if (t.dataset && t.dataset.cedit) {
    const c = items.get(t.dataset.cedit),
      v = ceText(t).trim();
    if (c && v && v !== c.text) patch(t.dataset.cedit, { text: v });
    setTimeout(flush, 0);
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (!db) return;
  if (t.dataset.ra && sel && me) {
    begin();
    patch(sel, { [t.dataset.ra]: +t.value / 100 });
    commit();
    return;
  }
  if (t.id === 'bsel') {
    location.hash = '#b-' + t.value;
    return;
  }
  if (t.id === 'bdin' && cur) {
    w(db.doc('boards/' + cur).update({ date: /^\d{4}-\d{2}-\d{2}$/.test(t.value) ? t.value : '' }));
    return;
  }
  if ((t.dataset.wf || t.dataset.pf) && sel && me) {
    commitField(t);
    return;
  }
  if (t.dataset.pn || t.dataset.pc) {
    const np = clone(people);
    if (t.dataset.pn) np[t.dataset.pn].n = t.value.trim() || (t.dataset.pn === 'a' ? 'Person A' : 'Person B');
    if (t.dataset.pc && okColor(t.value)) {
      if (isGrey(t.value)) return toast('Grau gehört der App');
      np[t.dataset.pc].c = t.value;
    }
    w(db.doc('meta/people').set(np));
  }
});
document.addEventListener('input', e => {
  {
    const t = e.target;
    if (t.classList && t.classList.contains('ce') && e.inputType === 'insertText' && e.data === ' ') {
      const tx = ceText(t),
        o = ceOffset(t),
        L = lineAt(tx, o),
        pre = tx.slice(L.a, o),
        m = /^([ ]*)(-|\*|\[\]|\[ \]) $/.exec(pre);
      if (m) {
        ceReplace(t, L.a + m[1].length, o, m[2][0] === '[' ? '☐ ' : '• ');
      }
    }
  }
  const ga = e.target.dataset && e.target.dataset.ga;
  if (ga) {
    refShow[ga] = +e.target.value / 100;
    saveRefShow();
    renderLines();
    const b = $('[data-act="refm"]');
    if (b) b.classList.toggle('on', refFiltered());
    return;
  }
  const ra = e.target.dataset && e.target.dataset.ra;
  if (ra && sel && items.get(sel)) {
    const o = items.get(sel);
    items.set(sel, { ...o, [ra]: +e.target.value / 100 });
    renderLines();
    return;
  }
  if (e.target.tagName === 'TEXTAREA') relayoutSoon();
});
document.addEventListener('keydown', e => {
  const t = e.target,
    typing = (t.matches && t.matches('textarea,input')) || t.isContentEditable;
  if (t.isContentEditable && t.classList.contains('ce') && (e.key === 'Enter' || e.key === 'Tab') && !e.isComposing) {
    const tx = ceText(t),
      o = ceOffset(t);
    if (o >= 0) {
      const L = lineAt(tx, o),
        m = LIST.exec(L.line);
      if (m && e.key === 'Tab') {
        e.preventDefault();
        const k = lkind(m),
          mk = m[0].slice(m[1].length),
          body = L.line.slice(m[0].length);
        if (e.shiftKey) {
          if (m[1].length >= 2) {
            const nk = k === 'al' ? 'A: ' : mk;
            ceReplace(t, L.a, L.b, m[1].slice(2) + nk + body);
            ceSelect(t, Math.max(L.a, o - 2));
          }
        } else {
          const nk = k === 'AU' ? 'a) ' : k === 'num' ? '1. ' : mk;
          ceReplace(t, L.a, L.b, m[1] + '  ' + nk + body);
          ceSelect(t, o + 2);
        }
        ceRenumber(t);
        return;
      }
      if (m && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (L.line.length === m[0].length) {
          if (m[1].length >= 2) {
            ceReplace(t, L.a, L.a + 2, '');
            ceSelect(t, L.b - 2);
          } else if (L.b >= tx.length) {
            ceReplace(t, L.a, L.b, '\n');
            ceSelect(t, L.a);
          } else ceReplace(t, L.a + m[1].length, L.b, '');
        } else {
          const mk = m[0].slice(m[1].length),
            nx = m[3] ? '☐ ' : mk;
          ceReplace(t, o, o, '\n' + m[1] + nx);
        }
        ceRenumber(t);
        return;
      }
    }
    if (e.key === 'Tab') return;
  }
  if (t.isContentEditable && e.key === 'Enter' && !e.isComposing) {
    if (e.shiftKey) {
      if (CE !== 'plaintext-only') {
        e.preventDefault();
        document.execCommand('insertText', false, '\n');
      }
      return;
    }
    e.preventDefault();
    if (t.classList.contains('ce') && t.dataset.tx) {
      rendering = true;
      saveEdit(t.dataset.tx, ceText(t));
      t.blur();
      rendering = false;
    } else t.blur();
    if (!t.dataset.cedit) {
      sel = null;
      render();
    }
    return;
  }
  if (t.isContentEditable && e.key === 'Escape') {
    if (t.classList.contains('ce') && t.dataset.tx) {
      rendering = true;
      saveEdit(t.dataset.tx, ceText(t));
      t.blur();
      rendering = false;
    } else t.blur();
    sel = null;
    render();
    return;
  }
  if (t.classList && t.classList.contains('ttl-in') && e.key === 'Enter') {
    e.preventDefault();
    t.blur();
    sel = null;
    render();
    return;
  }
  if (t.id === 'comp' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    const v = t.value;
    t.value = '';
    const id = appendCard(v);
    if (id && !(e.ctrlKey || e.metaKey)) {
      sel = id;
      fresh.add(id);
      focusEd = 'ptitle';
    }
    render();
    return;
  }
  if (t.dataset && t.dataset.ed) {
    if (e.key === 'Escape') {
      e.preventDefault();
      editingId = null;
      if (fresh.has(t.dataset.ed) && !t.value.trim()) sel = null;
      else saveEdit(t.dataset.ed, t.value);
      render();
      return;
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      t.blur();
      return;
    }
  }
  if (t.dataset && t.dataset.key === 'cm' && e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendComment();
    return;
  }
  if (t.dataset && t.dataset.key === 'cm' && e.key === 'Escape') {
    cmOpen = false;
    render();
    return;
  }
  if (e.key === 'Escape' && roleOpen) {
    roleOpen = false;
    render();
    return;
  }
  if (e.key === 'Escape' && refFocus) {
    refFocus = null;
    render();
    return;
  }
  if (
    ((t.classList && t.classList.contains('pin')) || (t.classList && t.classList.contains('bren'))) &&
    e.key === 'Enter'
  ) {
    t.blur();
    return;
  }
  if (typing) {
    if (e.key === 'Escape') t.blur();
    return;
  }
  const mod = e.ctrlKey || e.metaKey,
    k = e.key.toLowerCase();
  if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) {
    e.preventDefault();
    doRedo();
    return;
  }
  if (mod && k === 'z') {
    e.preventDefault();
    doUndo();
    return;
  }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !mod) {
    e.preventDefault();
    const ids = [...$('#flow').querySelectorAll('.it')].map(x => x.dataset.id).filter(x => !lockedBy(x));
    if (!ids.length) return;
    let i = ids.indexOf(sel);
    i =
      i < 0
        ? e.key === 'ArrowDown'
          ? 0
          : ids.length - 1
        : clamp(i + (e.key === 'ArrowDown' ? 1 : -1), 0, ids.length - 1);
    sel = ids[i];
    render();
    ensureVisible(sel);
    return;
  }
  if (e.key === 'Enter' && sel && !mod) {
    e.preventDefault();
    sel = null;
    render();
    return;
  }
  if (e.key === 'Escape' && (drag || cmtDrag || secDrag)) {
    cancelDrag();
    return;
  }
  if (e.key === 'Escape') {
    if (linkFrom || tool === 'ref') cancelLink();
    else if (sel) {
      sel = null;
      render();
    }
    $('#pop').hidden = true;
    $('#cfg').hidden = true;
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
    const it = items.get(sel);
    if (it && me && (it.type !== 'hl' || ab(it.by) === me)) {
      requestDelete(sel);
      render();
    }
    return;
  }
  if (mod || e.altKey) return;
  if (k === 'l') {
    const on = !anyRef();
    for (const x of ['fc', 'tc', 'fh', 'th']) refShow[x] = on;
    saveRefShow();
    render();
  }
});
new ResizeObserver(relayoutSoon).observe($('#flow'));
addEventListener('resize', relayoutSoon);
setInterval(relayoutSoon, 60000);

document.addEventListener('focusout', e => {
  const t = e.target;
  if (!t.classList || !t.classList.contains('bren')) return;
  const id = t.dataset.bren,
    v = t.value.trim();
  renaming = null;
  if (boards.some(x => x.id === id && (x.title || '') !== v)) {
    boards = boards.map(x => (x.id === id ? { ...x, title: v } : x));
    w(db.doc('boards/' + id).update({ title: v }));
  }
  setTimeout(renderTop);
});
