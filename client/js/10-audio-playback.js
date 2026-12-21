/* One original-audio player per board view; no audio is written into cards. */
let sourcePlayback = null;

const playTime = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
// seconds of speech behind a card; unknown until the server has seen its current word range
// a joined card may consist of several parts of the recording
function speechSeconds({ source } = {}) {
  if (!source || source.recordingId !== tr?.state?.id) return undefined;
  return [source, ...(source.more || [])].reduce((n, s) => n + tr.durations[s.wordStart + '-' + s.wordEnd], 0) || undefined;
}
function playProgress() {
  const { currentTime, duration } = sourcePlayback.audio;
  return duration > 0 && Number.isFinite(duration) ? Math.min(1, currentTime / duration) : 0;
}
// at rest the length of the speech, while playing the time that has passed
function playLabel(id) {
  const seconds = speechSeconds(items.get(id));
  if (seconds === undefined) return '';
  return playTime(sourcePlayback?.cardId === id ? Math.round(seconds) * playProgress() : Math.round(seconds));
}

function sourceAudioButton(id) {
  const playing = sourcePlayback?.cardId === id, time = playLabel(id);
  const label = (playing ? 'Wiedergabe stoppen' : 'Originalaudio abspielen') +
    (!playing && time ? `, Dauer ${time}` : '');
  return `<button class="mini src-audio" data-act="sourceAudio" data-id="${esc(id)}" aria-pressed="${playing}" aria-label="${label}" title="${label}"` +
    `${playing ? ` style="--played:${playProgress()}"` : ''}>${ic(playing ? 'stopq' : 'play')}${time ? `<span class="src-time">${time}</span>` : ''}</button>`;
}

function paintPlayback() {
  const button = sourcePlayback && $(`#flow .src-audio[data-id="${CSS.escape(sourcePlayback.cardId)}"]`);
  if (!button) return;
  button.style.setProperty('--played', playProgress());
  const time = button.querySelector('.src-time');
  if (time) time.textContent = playLabel(sourcePlayback.cardId);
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

/* `asked`: not pressed here but wanted by Buddy. `started` says whether the browser let it: 'shown', 'blocked', 'failed'. */
function toggleSourceAudio(cardId, asked = false) {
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
  audio.addEventListener('timeupdate', () => { if (sourcePlayback === playback) paintPlayback(); });
  audio.addEventListener('ended', () => finish(false));
  audio.addEventListener('error', () => finish(true));
  audio.src = '/api/boards/' + encodeURIComponent(cur) + '/audio/' + encodeURIComponent(cardId);
  // Start directly in the user's click handler (including mobile browsers).
  playback.started = audio.play().then(() => 'shown', e => {
    const blocked = asked && e.name === 'NotAllowedError';
    finish(!blocked);
    return blocked ? 'blocked' : 'failed';
  });
  render();
}

addEventListener('pagehide', stopSourceAudio);
