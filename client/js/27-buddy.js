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
    button('Live-Aufnahme starten', () => startLiveRecording(board));
    button('Audiopsy-Transkript öffnen …', () => pickFiles(false, async ([f]) => {
      if (f && cur === board) await send({ action: 'import', data: f.data });
    }));
    return;
  }
  const info = document.createElement('p');
  info.textContent = state.cards.length + ' Beiträge · ' + state.total + ' Wörter' +
    (state.error ? ' · ' + state.error : '');
  menu.append(info);
  if (state.metrics) {
    const m = state.metrics, stats = document.createElement('p');
    stats.textContent = (state.experiment?.model || 'Ollama') + ' · ' + m.attempts + ' Anfragen · ' +
      (m.wallMs / 1000).toFixed(1) + ' s · ' + m.failures + ' Fehler' +
      (m.tokenReports ? ' · ' + m.inputTokens + '/' + m.outputTokens + ' Tokens (Ein/Aus, ' + m.tokenReports + ' gemessen)' : '');
    menu.append(stats);
  }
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

/* Keep recording controls outside the transient board popup. */
let liveRecording = false;
async function startLiveRecording(board) {
  if (liveRecording) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioContext)
    return toast('Mikrofon benötigt HTTPS oder localhost.', 6000, true);
  if (!confirm('Lokale Audioaufnahme starten? Beide Gesprächsteilnehmer müssen einverstanden sein.')) return;
  liveRecording = true;
  let context, media, node, source, socket, wake, timer, stopped = false, cleaned = false;
  const panel = document.createElement('section');
  panel.style.cssText = 'position:fixed;bottom:12px;left:12px;right:12px;max-width:520px;margin:auto;z-index:9999;background:var(--bg,#222);color:var(--fg,#fff);border:2px solid #ff4f00;border-radius:12px;padding:12px;box-shadow:0 4px 20px #0005';
  const status = document.createElement('p'), transcript = document.createElement('p');
  const stop = document.createElement('button');
  status.textContent = 'Mikrofon wird vorbereitet …';
  transcript.style.cssText = 'max-height:120px;overflow:auto;white-space:pre-wrap';
  stop.textContent = 'Aufnahme stoppen';
  panel.append(status, transcript, stop);
  document.body.append(panel);
  $('#pop').hidden = true;
  let finalText = '', partial = '';
  function render() { transcript.textContent = finalText.slice(-1200) + partial; }
  async function releaseAudio() {
    media?.getTracks().forEach(track => track.stop());
    source?.disconnect();
    node?.disconnect();
    if (context && context.state !== 'closed') await context.close().catch(() => {});
    await wake?.release().catch(() => {});
  }
  async function cleanup(message) {
    if (cleaned) return;
    cleaned = true;
    clearTimeout(timer);
    await releaseAudio();
    socket?.close();
    liveRecording = false;
    status.textContent = message;
    stop.disabled = false;
    stop.textContent = 'Schließen';
    stop.onclick = () => panel.remove();
    window.removeEventListener('pagehide', onLeave);
  }
  function onLeave() { media?.getTracks().forEach(track => track.stop()); socket?.close(); }
  window.addEventListener('pagehide', onLeave);
  function fail(message) { void cleanup(message); }
  function sendEnd() {
    clearTimeout(timer);
    void releaseAudio();
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'end' }));
      timer = setTimeout(() => fail('Abschluss nicht bestätigt. Bitte Transkription prüfen.'), 240000);
    } else fail('Verbindung unterbrochen.');
  }
  stop.onclick = () => {
    if (stopped || cleaned) return;
    stopped = true;
    stop.disabled = true;
    status.textContent = 'Aufnahme wird abgeschlossen …';
    if (!node) { fail('Aufnahme abgebrochen.'); return; }
    node.port.postMessage('stop');
    timer = setTimeout(() => fail('Audioabschluss nicht bestätigt.'), 3000);
  };
  try {
    context = new AudioContext();
    await context.resume();
    media = await navigator.mediaDevices.getUserMedia({ audio: {
      channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false
    } });
    if (cleaned) { await releaseAudio(); return; }
    await context.audioWorklet.addModule('/pcm-worklet.js');
    if (cleaned) return;
    const url = new URL('/ws/recording', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('b', board);
    socket = new WebSocket(url);
    timer = setTimeout(() => fail('Keine Aufnahmeverbindung.'), 45000);
    socket.onopen = () => socket.send(JSON.stringify({ type: 'start', sampleRate: context.sampleRate }));
    socket.onerror = () => fail('Aufnahmeverbindung fehlgeschlagen.');
    socket.onclose = () => fail('Aufnahmeverbindung beendet. Bitte Transkription prüfen.');
    socket.onmessage = ({ data }) => {
      if (cleaned) return;
      const event = JSON.parse(data);
      if (event.type === 'ready') {
        clearTimeout(timer);
        source = context.createMediaStreamSource(media);
        node = new AudioWorkletNode(context, 'twine-pcm');
        node.port.onmessage = ({ data }) => {
          if (cleaned) return;
          if (data === 'stopped') { sendEnd(); return; }
          if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 1048576)
            return fail('Audioverbindung überlastet.');
          socket.send(data);
        };
        node.onprocessorerror = () => fail('Audioverarbeitung fehlgeschlagen.');
        source.connect(node);
        node.connect(context.destination);
        status.textContent = '● Aufnahme läuft';
        context.onstatechange = () => {
          if (!stopped && !cleaned && context.state !== 'running')
            fail('Mikrofonaufnahme unterbrochen.');
        };
        for (const track of media.getTracks()) track.onended = () => {
          if (!stopped && !cleaned) fail('Mikrofon nicht mehr verfügbar.');
        };
        navigator.wakeLock?.request('screen').then(lock => {
          if (cleaned || stopped) void lock.release(); else wake = lock;
        }).catch(() => {});
      } else if (event.type === 'partial') { partial = event.text; render(); }
      else if (event.type === 'final') {
        finalText += event.words.map(word => word[1]).join(' ') + ' ';
        partial = ''; render();
      } else if (event.type === 'end') {
        void cleanup(event.error ? 'Aufnahme beendet: ' + event.error : 'Aufnahme gespeichert.');
      } else if (event.type === 'error') fail(event.error || 'Aufnahmefehler.');
    };
  } catch (error) { fail('Mikrofon konnte nicht gestartet werden: ' + error.message); }
}
