/* One original-audio player per board view; no audio is written into cards. */
let sourcePlayback = null;

function sourceAudioButton(id) {
  const playing = sourcePlayback?.cardId === id;
  const label = playing ? 'Wiedergabe stoppen' : 'Originalaudio abspielen';
  return `<button class="mini" data-act="sourceAudio" data-id="${esc(id)}" aria-pressed="${playing}" aria-label="${label}" title="${label}">${ic(playing ? 'stopq' : 'play')}</button>`;
}

function stopSourceAudio() {
  const previous = sourcePlayback;
  if (!previous) return;
  sourcePlayback = null;
  previous.audio.pause();
  previous.audio.removeAttribute('src');
  previous.audio.load();
  render();
}

function toggleSourceAudio(cardId) {
  const same = sourcePlayback?.cardId === cardId;
  stopSourceAudio();
  if (same || !cur || !me || !items.get(cardId)?.source) return;
  const audio = new Audio();
  const playback = { audio, cardId };
  sourcePlayback = playback;
  const finish = error => {
    if (sourcePlayback !== playback) return;
    stopSourceAudio();
    if (error) toast('Originalaudio nicht verfügbar.', 4000, true);
  };
  audio.addEventListener('ended', () => finish(false));
  audio.addEventListener('error', () => finish(true));
  audio.src = '/api/boards/' + encodeURIComponent(cur) + '/audio/' + encodeURIComponent(cardId);
  // Start directly in the user's click handler (including mobile browsers).
  audio.play().catch(() => finish(true));
  render();
}

addEventListener('pagehide', stopSourceAudio);
