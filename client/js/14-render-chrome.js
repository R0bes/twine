/* ================= render: chrome ================= */
// Buttons that look the same stay the same elements, so that a click is not lost when somebody else changes the board.
function setMarkup(el, html) {
  if (el.markup !== html) el.innerHTML = el.markup = html;
}
function renderTools() {
  setMarkup($('#ctl1'),
    btn('undo', 'undo', 'Rückgängig (Strg+Z)', undoStack.length ? '' : 'disabled') +
    btn('redo', 'redo', 'Wiederherstellen (Strg+Shift+Z)', redoStack.length ? '' : 'disabled'));
  const n = cardCount(), some = n.visible !== n.total;
  setMarkup($('#ctl2'),
    `<button data-act="cards" class="ccount${some ? ' on' : ''}" title="${some ? `${n.visible} von ${n.total} Karten sichtbar${n.hidden.length ? ', ' + n.hidden.length + ' ausgeblendet' : ''}` : `${n.total} Karten`}" aria-label="Karten: ${some ? `${n.visible} von ${n.total} sichtbar` : n.total}">${ic('card')}<span>${some ? n.visible + ' / ' + n.total : n.total}</span></button>` +
    `<button data-act="refm" class="${refFiltered() ? 'on' : ''}" data-tip="Referenzlinien (L)" aria-label="Referenzlinien">${ic(anyRef() ? 'eye' : 'eyeoff')}</button>` +
    `<button data-act="focusm" class="${focusF.size ? 'on' : ''}" data-tip="${focusF.size ? 'Fokus: ' + esc([...focusF].map(k => FILTERS()[k]).join(' · ')) : 'Fokusfilter'}" aria-label="Fokusfilter">${ic('filter')}${focusF.size ? `<span class="badge">${focusF.size}</span>` : ''}</button>` +
    (me ? `<button class="participant-trigger" data-act="participants" data-tip="Gesprächsteilnehmende" aria-label="Gesprächsteilnehmende">${['a', 'b'].map(p => participantAvatar(p)).join('')}</button>` : ''));
  $('#buddy-dock').hidden = !me;
  if (typeof renderReview === 'function') renderReview();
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

