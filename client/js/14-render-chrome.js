/* ================= render: chrome ================= */
function renderTools() {
  $('#ctl1').innerHTML =
    btn('undo', 'undo', 'Rückgängig (Strg+Z)', undoStack.length ? '' : 'disabled') +
    btn('redo', 'redo', 'Wiederherstellen (Strg+Shift+Z)', redoStack.length ? '' : 'disabled');
  $('#ctl2').innerHTML =
    `<button data-act="refm" class="${refFiltered() ? 'on' : ''}" data-tip="Referenzlinien (L)" aria-label="Referenzlinien">${ic(anyRef() ? 'eye' : 'eyeoff')}</button>` +
    `<button data-act="focusm" class="${focusF.size ? 'on' : ''}" data-tip="${focusF.size ? 'Fokus: ' + esc([...focusF].map(k => FILTERS()[k]).join(' · ')) : 'Fokusfilter'}" aria-label="Fokusfilter">${ic('filter')}${focusF.size ? `<span class="badge">${focusF.size}</span>` : ''}</button>` +
    `<button data-act="commentLayout" class="${sideComments ? 'on' : ''}" aria-pressed="${sideComments}" data-tip="${sideComments ? 'Kommentare in Karten anzeigen' : 'Kommentare daneben anzeigen'}" aria-label="Kommentaransicht wechseln">${ic('commentlayout')}</button>` +
    (me ? `<button class="participant-trigger" data-act="participants" data-tip="Gesprächsteilnehmende" aria-label="Gesprächsteilnehmende">${['a', 'b'].map(p => participantAvatar(p)).join('')}</button>` : '');
  $('#buddy-dock').hidden = !me;
  vp.className = linkFrom || tool === 'ref' ? 'mk' : 'pan';
  vp.classList.toggle('redit', !!(me && sel && refEdit === sel));
  applyPanMode();
}
function renderTop() {
  const b = boards.find(x => x.id === cur);
  renderTitle(b);
  const root = document.documentElement.style;
  root.setProperty('--arm-me', editorColor({ presence: { color: getProfile()?.c } }));
  root.setProperty('--arm-other', 'var(--acc)');
  renderCard();
  document.documentElement.style.setProperty('--mc', pc(author()));
}

