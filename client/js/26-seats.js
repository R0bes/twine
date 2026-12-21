/* ================= board invites and editor profile ================= */
const seatBox = $('#seat');
const seatFail = () => toast('Das hat nicht geklappt.', 4000, true);
function openInvite() {
  if (!seatInfo.invites.length) api('POST', `boards/${boardId}/invites`, {}).catch(seatFail);
  renderSeat();
}
/* A running invite is a small card that comes out of the visiting card to the left: the icons to pass on and a
   button to call it off. It stays until it is used, called off or expired; the time left is in the seat's dot.
   Somebody asking to come in, and the news that somebody did, appear in the same place. */
const LIVE_TTL = 3 * 60 * 1000;
let seatT,
  seatShown = '';
const seatIcon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
function renderSeat() {
  if (!seatInfo) return;
  clearTimeout(seatT);
  const base = `boards/${boardId}/`,
    now = Date.now(),
    live = seatInfo.invites.filter(i => !i.exp || i.exp > now),
    waiting = live.find(i => i.guest),
    inv = waiting || live[0],
    btns = [];
  let html = '';
  const b = (label, d, fn) => `<button data-i="${btns.push(fn) - 1}" aria-label="${label}">${seatIcon(d)}</button>`;
  const no = 'M6 6l12 12M18 6L6 18',
    yes = 'M5 12.5l4.5 4.5L19 7.5';
  const answer = accept => () => api('POST', base + 'invites/' + waiting.id, { accept }).catch(seatFail);
  if (waiting) {
    const g = waiting.guest;
    html = `<span class="who" style="--pc:${esc(okColor(g.c) || 'inherit')}">${esc(g.name || 'Jemand')}</span>${b('Reinlassen', yes, answer(true))}${b('Ablehnen', no, answer(false))}`;
  } else if (seatInfo.joined.length) {
    html = `<span class="who">${seatInfo.joined.map(n => esc(n || 'Jemand')).join(', ')} ist da</span>${b('OK', yes, () => api('POST', base + 'seen', {}).catch(seatFail))}`;
  } else if (inv) {
    html = `<span class="code">${inv.icons.map(i => `<i>${INVITE_ICONS[i]}</i>`).join('')}</span>${b(
      'Abbrechen',
      no,
      () => {
        api('DELETE', base + 'invites/' + inv.id).catch(seatFail);
      }
    )}`;
  }
  if (inv) {
    card.timer('other', inv.exp, LIVE_TTL);
    if (inv.exp) seatT = setTimeout(renderSeat, inv.exp - now + 50);
  } else card.timer(null);
  const wasHidden = seatBox.hidden;
  seatBox.hidden = !html;
  if (html !== seatShown) seatBox.innerHTML = seatShown = html;
  seatBox.onclick = e => {
    const t = e.target.closest('[data-i]');
    if (t) btns[t.dataset.i]();
  };
  if (html && wasHidden) {
    followCard();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      seatBox.animate(
        [
          { opacity: 0, transform: 'translateX(40px) scale(.9)' },
          { opacity: 1, transform: 'none' }
        ],
        { duration: 380, easing: 'cubic-bezier(.3, 1.15, .5, 1)' }
      );
  }
}
// keeps the box against the left edge of the visiting card, whatever shape that has right now
function followCard() {
  if (seatBox.hidden) return;
  const r = card.el.getBoundingClientRect();
  seatBox.style.right = Math.max(8, document.documentElement.clientWidth - r.left + 8) + 'px';
  requestAnimationFrame(followCard);
}
/* The visiting card belongs to the start page around this board (see start.html); the board tells it who
   is here and what opening, confirming and the plus buttons do. On a board it is a stack of both people. */
const card = shell.card;
let cardBusy = false,
  cardShown = false,
  cardBefore = null;
function renderCard() {
  if (!me || !peopleLoaded || !seatInfo || document.body.classList.contains('leaving')) return;
  if (card.state === 'corner') return;
  const profile = getProfile();
  const peer = peers.find(p => !p.isMe && p.presence?.name);
  card.data(
    { name: profile?.n || 'Dieses Gerät', color: profile?.c || PERSON_COLORS[0] },
    peer ? { name: editorName(peer), color: editorColor(peer), online: true, plus: true } : null
  );
  if (!cardShown && !document.body.classList.contains('entering')) {
    cardShown = true;
    shell.ready();
    card.go('stack').then(() => (card.watching = true));
  }
}
function openCard() {
  if (!me || cardBusy || card.state !== 'stack') return;
  const profile = getProfile();
  cardBefore = { name: profile?.n || 'Dieses Gerät', color: profile?.c || PERSON_COLORS[0] };
  card.go('corner');
  parent.focus();
}
async function closeCard(save) {
  if (cardBusy || card.state !== 'corner' || card.flying) return;
  const before = cardBefore;
  let changed = false;
  if (save) {
    const n = card.input.value.trim();
    if (!/\p{L}/u.test(n)) return card.input.focus();
    changed = n !== before.name || card.color !== before.color;
    if (changed) setProfile(n, card.color);
    card.input.value = n;
  } else card.reset(before);
  cardBusy = true;
  await card.collapse();
  const back = card.go('stack');
  window.focus();
  if (changed) {
    publishEditorProfile();
    render();
  }
  cardBusy = false;
  await back;
  renderCard();
}
shell.board = {
  open: openCard,
  color: () => {},
  plus: () => {
    if (card.state === 'corner') closeCard(true);
    openInvite();
  },
  key: e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      closeCard(true);
    }
    if (e.key === 'Escape') closeCard(false);
  }
};
document.addEventListener(
  'pointerdown',
  () => {
    if (card.state === 'corner') closeCard(true);
  },
  true
);

function publishEditorProfile() {
  const profile = getProfile();
  room?.presence({ name: profile?.n || 'Dieses Gerät', color: profile?.c, followBuddy: followBuddy() }).catch(() => {});
}

function participantAvatar(p) { return `<span class="participant-avatar" style="--person:${esc(pc(p))}">${esc(speakerInitial(p))}</span>`; }

function openParticipants(anchor) {
  const pop = $('#pop');
  if (!pop.hidden && pop.dataset.kind === 'participants') { pop.hidden = true; return; }
  pop.dataset.kind = 'participants';
  const names = ['Ocker', 'Grün', 'Petrol', 'Blau', 'Violett', 'Beere'];
  const fields = ['a', 'b'].map(p => {
    const colors = [...new Set([...PERSON_COLORS, people[p].c])];
    return `<div class="participant-row" data-person="${p}"><div class="participant-name">${participantAvatar(p)}<input name="name-${p}" aria-label="Name – ${DEFAULT_PEOPLE[p].n}" required maxlength="40" value="${esc(people[p].n)}"></div>
      <div class="participant-colors" role="group" aria-label="Farbe – ${DEFAULT_PEOPLE[p].n}">${colors.map(c =>
        `<label class="participant-swatch" style="--person:${esc(c)}" title="${names[PERSON_COLORS.indexOf(c)] || 'Eigene Farbe'}"><input type="radio" name="color-${p}" value="${esc(c)}" aria-label="${names[PERSON_COLORS.indexOf(c)] || 'Eigene Farbe'}"${c === people[p].c ? ' checked' : ''}><span>${ic('check')}</span></label>`).join('')}</div></div>`;
  });
  pop.innerHTML = `<form class="participant-form"><div class="participant-heading">Gesprächsteilnehmende<button type="button" class="participant-close" aria-label="Schließen" title="Schließen">${ic('x')}</button></div>${fields.join('')}<div class="participant-footer"><button class="participant-save" type="submit" title="Speichern" aria-label="Speichern">${ic('check')}</button></div></form>`;
  const form = pop.querySelector('form');
  form.querySelector('.participant-close').onclick = () => { pop.hidden = true; };
  form.addEventListener('input', () => {
    const data = new FormData(form);
    for (const p of ['a', 'b']) {
      const avatar = form.querySelector(`[data-person="${p}"] .participant-avatar`);
      avatar.textContent = data.get('name-' + p).trim().charAt(0).toUpperCase() || p.toUpperCase();
      avatar.style.setProperty('--person', data.get('color-' + p));
    }
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(form);
    const patch = {};
    for (const p of ['a', 'b']) {
      const n = data.get('name-' + p).trim(), c = okColor(data.get('color-' + p));
      if (!n || !c) return;
      if (n !== people[p].n || c !== people[p].c) patch[p] = { n, c, t: Date.now() };
    }
    // A new board has no document for its participants yet, so an update would be refused.
    if (Object.keys(patch).length) w(db.doc('meta/people').set({ ...people, ...patch }));
    pop.hidden = true;
  });
  pop.hidden = false;
  placePop(anchor);
}
