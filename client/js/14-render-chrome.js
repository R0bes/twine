/* ================= render: chrome ================= */
function renderTools() {
  $('#ctl1').innerHTML =
    btn('undo', 'undo', 'Rückgängig (Strg+Z)', undoStack.length ? '' : 'disabled') +
    btn('redo', 'redo', 'Wiederherstellen (Strg+Shift+Z)', redoStack.length ? '' : 'disabled');
  $('#ctl2').innerHTML =
    `<button data-act="refm" class="${refFiltered() ? 'on' : ''}" data-tip="Referenzlinien (L)" aria-label="Referenzlinien">${ic(anyRef() ? 'eye' : 'eyeoff')}</button>` +
    `<button data-act="focusm" class="${focusF.size ? 'on' : ''}" data-tip="${focusF.size ? 'Fokus: ' + esc([...focusF].map(k => FILTERS()[k]).join(' · ')) : 'Fokusfilter'}" aria-label="Fokusfilter">${ic('filter')}${focusF.size ? `<span class="badge">${focusF.size}</span>` : ''}</button>` +
    `<button data-act="buddy" data-tip="Twine Buddy" aria-label="Twine Buddy">${ic('bot')}</button>`;
  $('#ctl3').innerHTML =
    (me ? `<button data-act="shared" class="${shared ? 'on' : ''}" data-tip="${shared ? 'Gemeinsames Gerät' : 'Gemeinsam benutzen'}" aria-label="Gemeinsam benutzen" aria-pressed="${shared}">${ic('both')}${sharedWaiting() ? '<span class="badge">1</span>' : ''}</button>` : '');
  vp.className = linkFrom || tool === 'ref' ? 'mk' : 'pan';
  vp.classList.toggle('redit', !!(me && sel && refEdit === sel));
  applyPanMode();
}
function renderTop() {
  const b = boards.find(x => x.id === cur);
  renderTitle(b);
  const root = document.documentElement.style;
  root.setProperty('--arm-me', me ? pc(me) : 'var(--acc)');
  root.setProperty('--arm-other', me && claimed(other(me)) ? pc(other(me)) : 'var(--acc)');
  renderCard();
  document.documentElement.style.setProperty('--mc', me ? pc(me) : 'var(--acc)');
}
