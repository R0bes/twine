/* ================= Twine Buddy: clipboard exchange ================= */
const buddyPath = p => `boards/${cur}/${p}`;
const BUDDY_ERRORS = {
  bad_file: 'Diese Datei passt hier nicht.',
  other_board: 'Die Antwort gehört zu einem anderen Board.',
  unknown_exchange: 'Zu dieser Antwort gibt es keinen Export (mehr). Bitte neu exportieren.',
  duplicate_ids: 'In der Antwort kommt eine id doppelt vor.',
  duplicate: 'Diese Aufnahme ist schon im Board.',
  too_large: 'Zu groß für dieses Board.',
  nothing_to_undo: 'Es gibt keinen Import zum Zurücknehmen.'
};
const SKIPPED = {
  changed: 'seit dem Export bearbeitet',
  commented: 'kommentiert, wird nicht gelöscht',
  exists: 'id schon vergeben',
  deleted_since: 'inzwischen gelöscht',
  missing: 'nicht (mehr) vorhanden',
  no_target: 'Ziel fehlt oder ausgelassen',
  invalid: 'ungültig'
};
const buddyFail = e => toast(BUDDY_ERRORS[e] || 'Das hat nicht geklappt.', 6000, true);
let buddyChanges = null;
let buddyBoard = null;

function buddyShow(html) {
  const pop = $('#pop');
  pop.innerHTML = `<div class="menu bmenu2"><h4>${ic('bot')}Twine Buddy</h4>${html}</div>`;
  pop.dataset.kind = 'buddy';
  pop.hidden = false;
  const r = $('#buddy-dock').getBoundingClientRect();
  pop.style.left = Math.max(8, r.left - pop.offsetWidth - 8) + 'px';
  pop.style.top = Math.max(8, Math.min(r.top, innerHeight - pop.offsetHeight - 8)) + 'px';
}
const bb = (act, label, extra = '') => `<button data-buddy="${act}" ${extra}>${label}</button>`;

const dock = $('#buddy-dock');
dock.innerHTML = `<button data-buddy="toggle" aria-label="Twine Buddy" title="Twine Buddy" aria-expanded="false">${ic('bot')}</button>
  <div id="buddy-actions" hidden>${[['prompt', 'promptcopy', 'Initialprompt kopieren'], ['copy', 'boardcopy', 'Board kopieren'], ['paste', 'paste', 'Buddy-Antwort einfügen']].map(([a, i, label]) => bb(a, ic(i), `title="${label}" aria-label="${label}"`)).join('')}</div>`;

async function buddyPreview(changes) {
  const p = await api('POST', buddyPath('buddy/import'), { changes, apply: false });
  buddyChanges = changes;
  buddyBoard = cur;
  const list = p.skipped
    .slice(0, 8)
    .map(s => `<p>${esc(s.about || s.id)}: ${SKIPPED[s.reason] || esc(s.reason)}</p>`)
    .join('');
  const n = p.summary.add + p.summary.update + p.summary.delete + p.rounds + Number(p.stateChanged);
  buddyShow(
    `<p>${p.summary.add} neu · ${p.summary.update} geändert · ${p.summary.delete} gelöscht${p.insights ? ` · davon ${p.insights} Buddy-Insights` : ''}</p>` +
      (p.skipped.length
        ? `<hr><p><b>${p.skipped.length} werden ausgelassen</b></p>${list}${p.skipped.length > 8 ? '<p>…</p>' : ''}`
        : '') +
      '<hr>' +
      bb('apply', 'Übernehmen', n ? '' : 'disabled') +
      bb('cancel', 'Abbrechen')
  );
}

const buddyActions = {
  toggle: () => {
    const actions = $('#buddy-actions');
    actions.hidden = !actions.hidden;
    dock.querySelector('[data-buddy="toggle"]').setAttribute('aria-expanded', String(!actions.hidden));
    if (actions.hidden && $('#pop').dataset.kind === 'buddy') $('#pop').hidden = true;
  },
  prompt: async () => {
    const d = await api('GET', buddyPath('buddy'));
    await copyText(d.instructions || '', 'Buddy-Initialprompt kopiert');
  },
  copy: async () => {
    const { instructions, ...data } = await api('GET', buddyPath('buddy/export'));
    await copyText(JSON.stringify(data), 'Board-JSON kopiert');
  },
  paste: () => {
    buddyShow('<textarea id="buddy-paste" rows="8" aria-label="Buddy-JSON" placeholder="JSON-Antwort hier einfügen"></textarea>' +
      bb('previewPaste', 'Vorschau') + bb('cancel', 'Abbrechen'));
    $('#buddy-paste').focus();
  },
  previewPaste: async () => {
    try {
      const input = $('#buddy-paste').value.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
      await buddyPreview(JSON.parse(input));
    } catch (e) { buddyFail(e instanceof SyntaxError ? 'bad_file' : e); }
  },
  apply: async () => {
    if (!buddyChanges || buddyBoard !== cur) return buddyFail('other_board');
    const b = cur;
    const p = await api('POST', buddyPath('buddy/import'), { changes: buddyChanges, apply: true });
    if (cur === b && p.historyId) recordBuddyHistory(p.historyId);
    buddyChanges = null;
    $('#pop').hidden = true;
    toast(
      `Übernommen: ${p.summary.add} neu, ${p.summary.update} geändert, ${p.summary.delete} gelöscht` +
        (p.skipped.length ? `, ${p.skipped.length} ausgelassen` : ''),
      5000
    );
  },
  cancel: () => {
    buddyChanges = null;
    $('#pop').hidden = true;
  }
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-buddy]');
  if (b && buddyActions[b.dataset.buddy]) Promise.resolve(buddyActions[b.dataset.buddy](b)).catch(buddyFail);
});
