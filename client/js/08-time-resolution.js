/* ================= time resolution ================= */
const whenLbl = w => {
  w = w || {};
  const D = parseD(w.d);
  return (D != null ? (w.cad ? '~' : '') + dayShort(new Date(D)) + ' ' : '') + (w.ca ? '~' : '') + (w.tm || '');
};
const whenHTML = w => {
  w = w || {};
  const D = parseD(w.d);
  return (
    (D != null ? `<span class="${w.cad ? 'ap' : ''}">${w.cad ? '~' : ''}${dayShort(new Date(D))}</span> ` : '') +
    (w.tm ? `<span class="${w.ca ? 'ap' : ''}">${w.ca ? '~' : ''}${esc(w.tm)}</span>` : '')
  );
};
const hasWhen = it => !!(it.when && (it.when.d || it.when.tm));
const hasSourceAudioTime = it => typeof it?.source?.recordingId === 'string';
const legacyAudioTime = it => !!it?.when?.src && it.when.src === it.when.d + ' ' + it.when.tm;
const fixedConversationTime = it => !!(it && (hasSourceAudioTime(it) || legacyAudioTime(it) ||
  (it.live && Number.isFinite(it.ts) && !hasWhen(it))));
function resolveTimes() {
  const res = new Map(),
    b = boards.find(x => x.id === cur),
    bday = parseD(b && b.date);
  let day = bday,
    prev = null;
  for (const it of flowItems()) {
    const w = hasSourceAudioTime(it) ? {} : it.when || {},
      D = parseD(w.d),
      M = tmMin(w.tm);
    if (D == null && M == null) {
      const source = it.source;
      const audio = source && typeof tr !== 'undefined' && tr?.board === cur && tr.state?.id === source.recordingId
        ? tr.timings?.[source.wordStart + '-' + source.wordEnd] : null;
      if (audio) {
        const conflict = Number.isFinite(audio.ts) && prev != null && audio.ts < prev;
        res.set(it.id, { ts: audio.ts, relative: audio.elapsedMs, audio: true, input: audio.input, auto: true, conflict });
        if (!it.draft && Number.isFinite(audio.ts) && !conflict) {
          prev = audio.ts;
          day = dayStart(audio.ts);
        }
        continue;
      }
      if (it.live && it.ts) {
        const conflict = prev != null && it.ts < prev;
        res.set(it.id, { ts: it.ts, auto: true, conflict });
        if (!conflict) {
          prev = it.ts;
          day = dayStart(it.ts);
        }
      }
      continue;
    }
    const base = D != null ? D : day != null ? day : dayStart(it.ts || Date.now());
    let ts = atMin(base, M != null ? M : 720);
    if (D == null) {
      if (prev != null) {
        for (let k = 0; k < 3 && ts < prev - 3 * 36e5; k++) ts = plusDays(ts, 1);
      } else if (day == null && ts > (it.ts || Date.now()) + 36e5) ts = plusDays(ts, -1);
    }
    const conflict = prev != null && ts < prev;
    res.set(it.id, { ts, approx: !!w.ca || M == null, dApprox: !!w.cad || D == null, inferred: D == null, conflict });
    if (!conflict) {
      prev = ts;
      day = dayStart(ts);
    }
  }
  for (const it of freeItems()) {
    if (!hasWhen(it)) continue;
    const w = it.when,
      D = parseD(w.d),
      M = tmMin(w.tm);
    res.set(it.id, {
      ts: atMin(D != null ? D : bday != null ? bday : dayStart(it.ts || Date.now()), M != null ? M : 720),
      approx: !!w.ca || M == null,
      inferred: D == null
    });
  }
  return res;
}

