/* ================= shared mode: one screen for both =================
   Once both people have allowed it for this board, any device can be switched to "Gemeinsam". It then stands for
   neither of them: one click accepts and edits cards, but nothing there counts as somebody's agreement. */
const sharedAllowed = () => !!(seatInfo?.shared.ok.a && seatInfo.shared.ok.b);
const sharedWaiting = () => !!(me && !shared && !sharedAllowed() && seatInfo?.shared.ok[other(me)]);
function applyShared() {
  const on = !!seatInfo?.shared.on;
  if (on === shared) return;
  shared = on;
  // Undoing must not reach what somebody did as themselves before, such as agreeing to a card.
  undoStack = [];
  redoStack = [];
  sel = null;
  focusF.delete('todo');
  document.body.classList.toggle('shared', on);
  room?.presence({ p: actor() || null }).catch(() => {});
}
function sharedMenuHTML() {
  const { ok } = seatInfo.shared, chk = on => `<i class="chk">${on ? ic('check') : ''}</i>`;
  const revoke = '<hr><button data-act="sharedRevoke">Freigabe zurückziehen</button>';
  if (sharedAllowed())
    return `<div class="menu shm"><button data-act="sharedOn" data-v="1" aria-pressed="${shared}">${chk(shared)}Gemeinsam</button>` +
      `<button data-act="sharedOn" data-v="" aria-pressed="${!shared}">${chk(!shared)}Nur ich (${esc(pname(me))})</button>` +
      `<p class="dim">Gemeinsam: Ein Klick gilt für euch beide, wenn ihr Karten annehmt oder bearbeitet. Zustimmen kann jede Person nur selbst.</p>${revoke}</div>`;
  return `<div class="menu shm"><p class="dim">Geräte gemeinsam benutzen? Dort gilt dann ein Klick für euch beide, wenn ihr Karten annehmt oder bearbeitet. Zustimmen kann jede Person weiterhin nur selbst. Beide geben das einmal frei:</p>` +
    ['a', 'b'].map(p => `<button data-act="sharedAllow" data-v="${p}" aria-pressed="${!!ok[p]}"${ok[p] ? ' disabled' : ''}>${chk(ok[p])}<i class="pdot" style="--pc:${pc(p)}"></i>${esc(pname(p))}</button>`).join('') +
    (ok.a || ok.b ? revoke : '') + '</div>';
}
function openSharedMenu() {
  const pop = $('#pop');
  pop.innerHTML = sharedMenuHTML();
  pop.dataset.kind = 'shared';
  pop.hidden = false;
  placePop($('[data-act="shared"]'));
}
function renderShared() {
  applyShared();
  const pop = $('#pop');
  if (!pop.hidden && pop.dataset.kind === 'shared') openSharedMenu();
}
function sharedAction(action, { v }) {
  const pop = $('#pop');
  if (action === 'shared') {
    if (!pop.hidden && pop.dataset.kind === 'shared') pop.hidden = true;
    else if (seatInfo) openSharedMenu();
    return;
  }
  if (action === 'sharedOn') pop.hidden = true;
  const body = action === 'sharedAllow' ? { allow: v } : action === 'sharedRevoke' ? { revoke: true } : { on: !!v };
  // Text that is still being typed belongs to the mode it was typed in.
  document.activeElement?.blur?.();
  api('POST', `boards/${boardId}/shared`, body).catch(seatFail);
}
