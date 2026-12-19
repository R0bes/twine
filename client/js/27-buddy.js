/* ================= Twine Buddy: rounds, export, import ================= */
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
  approved: 'bestätigt, wird nicht gelöscht',
  commented: 'kommentiert, wird nicht gelöscht',
  exists: 'id schon vergeben',
  deleted_since: 'inzwischen gelöscht',
  missing: 'nicht (mehr) vorhanden',
  no_target: 'Ziel fehlt oder ausgelassen',
  invalid: 'ungültig'
};
const buddyFail = e => toast(BUDDY_ERRORS[e] || 'Das hat nicht geklappt.', 6000, true);
const mmss = s => Math.floor(s / 60) + ':' + pad2(Math.floor(s % 60));
let buddyChanges = null;

function buddyShow(html) {
  const pop = $('#pop');
  pop.innerHTML = `<div class="menu bmenu2"><h4>${ic('bot')}Twine Buddy</h4>${html}</div>`;
  pop.dataset.kind = 'buddy';
  pop.hidden = false;
  placePop($('[data-act="buddy"]'));
}
const bb = (act, label, extra = '') => `<button data-buddy="${act}" ${extra}>${label}</button>`;

async function buddyMenu() {
  const d = await api('GET', buddyPath('buddy'));
  const rounds = d.rounds
    .map(
      r =>
        `<div class="round"><span title="${esc(r.name)}">${r.n}. ${esc(r.name)}</span><small>${mmss(r.duration)} · ${r.status === 'new' ? 'neu' : 'eingearbeitet'}</small>${r.status === 'new' ? '' : bb('reopen', ic('revert'), `data-id="${esc(r.id)}" aria-label="Aufnahme ${r.n} erneut mitschicken" title="Beim nächsten Export erneut mitschicken"`)}${bb('drop', ic('x'), `data-id="${esc(r.id)}" aria-label="Aufnahme ${r.n} entfernen" title="Aufnahme entfernen"`)}</div><label class="began">Beginn<input type="datetime-local" data-began="${esc(r.id)}" value="${esc(r.startedAt || '')}" /></label>`
    )
    .join('');
  buddyShow(
    (rounds || '<p>Noch keine Aufnahme in diesem Board.</p>') +
      '<hr>' +
      bb('transcription', 'Transkription prüfen …') + bb('add', 'Audiopsy-Datei hinzufügen …') +
      bb('export', 'Für Buddy exportieren') +
      bb('import', 'Antwort von Buddy einlesen …') +
      bb('undo', 'Letzten Import zurücknehmen', d.canUndo ? '' : 'disabled')
  );
}

function pickFiles(multiple, then) {
  const f = Object.assign(document.createElement('input'), {
    type: 'file',
    accept: '.json,application/json',
    multiple
  });
  f.onchange = async () => {
    try {
      const files = [];
      for (const x of [...f.files].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true })))
        files.push({ name: x.name.replace(/\.json$/i, ''), data: JSON.parse(await x.text()) });
      await then(files);
    } catch (e) {
      buddyFail(e instanceof SyntaxError ? 'bad_file' : e);
    }
  };
  f.click();
}

async function buddyPreview(changes) {
  const p = await api('POST', buddyPath('buddy/import'), { changes, apply: false });
  buddyChanges = changes;
  const list = p.skipped
    .slice(0, 8)
    .map(s => `<p>${esc(s.about || s.id)}: ${SKIPPED[s.reason] || esc(s.reason)}</p>`)
    .join('');
  const n = p.summary.add + p.summary.update + p.summary.delete + p.rounds;
  buddyShow(
    `<p>${p.summary.add} neu · ${p.summary.update} geändert · ${p.summary.delete} gelöscht · Aufnahmen eingearbeitet: ${p.rounds}</p>` +
      (p.outdated ? `<p>${p.outdated} bereits bestätigte Einträge müssen neu bestätigt werden.</p>` : '') +
      (p.skipped.length
        ? `<hr><p><b>${p.skipped.length} werden ausgelassen</b></p>${list}${p.skipped.length > 8 ? '<p>…</p>' : ''}`
        : '') +
      '<hr>' +
      bb('apply', 'Übernehmen', n ? '' : 'disabled') +
      bb('cancel', 'Abbrechen')
  );
}

const buddyActions = {
  transcription: () => transcriptionMenu(),
  add: () =>
    pickFiles(true, async files => {
      for (const { name, data } of files) {
        // only what the server keeps: audiopsy files carry much more
        const { words, segments, language, model, duration } = data;
        await api('POST', buddyPath('rounds'), {
          name,
          language,
          model,
          duration,
          words: words || (segments || []).flatMap(s => s.words || [])
        });
      }
      await buddyMenu();
    }),
  reopen: async b => {
    await api('POST', buddyPath('rounds/' + b.dataset.id), { status: 'new' });
    await buddyMenu();
  },
  drop: async b => {
    if (!confirm('Diese Aufnahme samt Transkript entfernen? Die Karten bleiben.')) return;
    await api('DELETE', buddyPath('rounds/' + b.dataset.id));
    await buddyMenu();
  },
  export: async () => {
    const data = await api('GET', buddyPath('buddy/export'));
    const title = str((boards.find(x => x.id === cur) || {}).title).replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'board';
    await TwineNet.downloads.save({ filename: `buddy-${title}-${iso(new Date())}.json`, data: JSON.stringify(data) });
    $('#pop').hidden = true;
  },
  import: () => pickFiles(false, async ([f]) => f && buddyPreview(f.data)),
  apply: async () => {
    const p = await api('POST', buddyPath('buddy/import'), { changes: buddyChanges, apply: true });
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
    return buddyMenu();
  },
  undo: async () => {
    const r = await api('POST', buddyPath('buddy/undo'));
    $('#pop').hidden = true;
    toast('Import zurückgenommen' + (r.kept ? `, ${r.kept} seither bearbeitete Einträge bleiben` : ''), 5000);
  }
};

document.addEventListener('change', e => {
  const id = e.target.dataset && e.target.dataset.began;
  if (!id) return;
  api('POST', buddyPath('rounds/' + id), { startedAt: e.target.value })
    .then(r => toast(r.timed ? `${r.timed} Karten haben eine neue Uhrzeit` : 'Gespeichert, keine Karte geändert', 4000))
    .catch(buddyFail);
});

document.addEventListener('click', e => {
  if (e.target.closest('[data-act="buddy"]')) {
    if (!$('#pop').hidden && $('#pop').dataset.kind === 'buddy') $('#pop').hidden = true;
    else buddyMenu().catch(buddyFail);
    return;
  }
  const b = e.target.closest('[data-buddy]');
  if (b) Promise.resolve(buddyActions[b.dataset.buddy](b)).catch(buddyFail);
});

/* Prototype review uses the existing board menu and authenticated API. */
async function transcriptionMenu() {
  const board = cur;
  const path = 'boards/' + board + '/transcription';
  const { state } = await api('GET', path);
  if (cur !== board) return;
  const pop = $('#pop');
  buddyShow('<h4>Transkription</h4>');
  const menu = pop.querySelector('.menu');
  const button = (label, action, parent = menu) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = async () => {
      if (cur !== board || b.disabled) return;
      b.disabled = true;
      try { await action(); } catch (e) { buddyFail(e); }
      finally { b.disabled = false; }
    };
    parent.append(b);
    return b;
  };
  const send = async payload => {
    await api('POST', path, { revision: state?.revision, ...payload });
    if (cur === board) await transcriptionMenu();
  };
  if (!state) {
    button('Audiopsy-Transkript öffnen …', () => pickFiles(false, async ([f]) => {
      if (f && cur === board) await send({ action: 'import', data: f.data });
    }));
    return;
  }
  const info = document.createElement('p');
  info.textContent = state.cards.length + ' Beiträge · ' + state.total + ' Wörter' +
    (state.error ? ' · ' + state.error : '');
  menu.append(info);
  button('Aktualisieren', transcriptionMenu);
  const process = button('Nächsten Abschnitt rekonstruieren', () => send({ action: 'process' }));
  process.disabled = state.busy || state.cards.at(-1)?.wordEnd === state.total - 1;
  for (const card of state.cards.filter(c => !c.promoted).slice(0, 12)) {
    const section = document.createElement('div');
    section.className = 'round';
    section.style.display = 'block';
    const speaker = document.createElement('select');
    for (const [value, label] of [['', 'Sprecher wählen'], ['a', 'Person A'], ['b', 'Person B']]) {
      const option = new Option(label, value);
      speaker.add(option);
    }
    speaker.value = card.speaker || '';
    const text = document.createElement('textarea');
    text.value = card.text;
    text.rows = 3;
    text.style.width = '100%';
    section.append(speaker, text);
    button('Als Karte übernehmen', async () => {
      if (!speaker.value || !text.value.trim()) return toast('Sprecher und Text prüfen.');
      await send({ action: 'review', id: card.id, speaker: speaker.value, text: text.value });
    }, section);
    menu.append(section);
  }
}
