/* ================= seats: invites, confirmation, "who are you" for the admin ================= */
let inviteFor = null;
const seatBox = $('#seat');
const seatFail = () => toast('Das hat nicht geklappt.', 4000, true);
function openInvite(seat) {
  inviteFor = seat;
  if (!seatInfo.invites.some(i => i.seat === seat)) createInvite();
  renderSeat();
}
function createInvite() {
  api('POST', `boards/${boardId}/invites`, { seat: inviteFor }).catch(seatFail);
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
    inv = waiting || live.find(i => i.seat === inviteFor) || live[0],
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
        inviteFor = null;
        api('DELETE', base + 'invites/' + inv.id).catch(seatFail);
      }
    )}`;
  }
  if (inv) {
    card.timer(inv.seat === me ? 'own' : 'other', inv.exp, LIVE_TTL);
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
// An unlocked admin opening a permanent board they have no seat on. Boards from before seats existed
// carry names, so ask which of them this is; without names it makes no difference.
async function chooseSeat(id) {
  const take = async seat => {
    try {
      await api('POST', `boards/${id}/seat`, { seat });
      location.reload();
    } catch (x) {
      seatFail();
    }
  };
  let names;
  try {
    ({ names } = await api('GET', `boards/${id}/seat`));
  } catch (x) {
    return seatFail();
  }
  if (!names.a && !names.b) return take('a');
  seatBox.hidden = false;
  seatBox.classList.add('ask');
  seatBox.innerHTML = `<div>Wer von beiden bist du?</div><div class="sbtns">${['a', 'b'].map(x => `<button data-s="${x}">${esc(names[x] || 'Jemand anderes')}</button>`).join('')}</div>`;
  seatBox.onclick = e => {
    const t = e.target.closest('[data-s]');
    if (t) take(t.dataset.s);
  };
}

/* The visiting card belongs to the start page around this board (see start.html); the board tells it who
   is here and what opening, confirming and the plus buttons do. On a board it is a stack of both people. */
const card = shell.card;
let cardBusy = false,
  cardShown = false,
  cardBefore = null,
  seatWasFree = false;
function renderCard() {
  if (!me || !peopleLoaded || !seatInfo || document.body.classList.contains('leaving')) return;
  const o = other(me);
  // a seat is taken a moment before its owner has written name and colour into it; until then it still
  // holds the defaults, and the welcome animation would fly the wrong colour
  const here = claimed(o) && (people[o].t || !seatWasFree);
  if (!claimed(o)) seatWasFree = true;
  card.data(
    { name: people[me].n || pname(me), color: people[me].c },
    here ? { name: pname(o), color: pc(o), online: !!online[o], plus: me === 'a' } : null
  );
  if (!cardShown && !document.body.classList.contains('entering')) {
    cardShown = true;
    shell.ready();
    card.go('stack').then(() => (card.watching = true));
  }
}
function openCard() {
  if (!me || cardBusy || card.state !== 'stack') return;
  cardBefore = { name: people[me].n || pname(me), color: people[me].c };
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
    syncProfile();
    render();
  }
  cardBusy = false;
  await back;
  renderCard();
}
shell.board = {
  open: openCard,
  // while the card is open, a picked colour is already the colour on the board (Escape takes it back)
  color: c => {
    if (card.state !== 'corner' || c === people[me].c) return;
    setProfile(people[me].n || pname(me), c);
    syncProfile();
    render();
  },
  plus: which => {
    const seat = which === 'own' ? me : other(me);
    if (card.state === 'corner') closeCard(true);
    openInvite(seat);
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
