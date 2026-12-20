'use strict';

// The recording has one stable section in the board's normal flow.
function ensureTranscriptionSection(state, store, boardId) {
  if (state?.mode !== 'raw' || !/^[a-f0-9-]{36}$/.test(state.id)) return;
  const path = 'items/' + state.id;
  if (store.get(path)) return;
  const ord = store.query('items').reduce((last, { data }) =>
    data.type === 'card' && data.mode !== 'free'
      ? Math.max(last, Number(data.endOrd ?? data.ord) || 0, Number(data.ord) || 0)
      : last, 0) + 1;
  store.batch([[path, { type: 'card', bid: boardId, role: 'abschnitt', mode: 'flow',
    title: 'Transkription', transcription: true, ord, endOrd: ord,
    ts: Date.now(), v: 1, acc: {} }]]);
}

const MIN_STATEMENT_WORDS = 12;
const TARGET_STATEMENT_WORDS = 28;
const MAX_STATEMENT_WORDS = 55;
const END_OF_SENTENCE = /[.!?…][»”’"')\]]*$/;

function suggestedCuts(words) {
  const cuts = [];
  let start = 0;
  for (let i = 1; i < words.length; i++) {
    const length = i - start;
    const previous = words[i - 1];
    const pause = words[i][2] - previous[3];
    // A following word confirms the pause and keeps already published cuts stable.
    if (length >= MAX_STATEMENT_WORDS ||
        (length >= 7 && pause >= 1.2) ||
        (length >= MIN_STATEMENT_WORDS && END_OF_SENTENCE.test(previous[1].trim())) ||
        (length >= TARGET_STATEMENT_WORDS && pause >= 0.55)) {
      cuts.push(i);
      start = i;
    }
  }
  return cuts;
}

function rawStatements(state) {
  if (!state.words.length) return [];
  const bounds = [0, ...(state.cuts ?? suggestedCuts(state.words))];
  if (!state.recording) bounds.push(state.words.length);
  return bounds.slice(0, -1).map((start, i) => {
    const end = bounds[i + 1], offsets = [];
    const startTime = state.words[start][2];
    let text = '', endTime = startTime;
    for (let j = start; j < end; j++) {
      const word = state.words[j][1].trim().replace(/\s+([,.;:!?…])/g, '$1');
      if (text && !/^[,.;:!?…]/.test(word)) text += ' ';
      offsets.push(text.length);
      text += word;
      endTime = Math.max(endTime, state.words[j][3]);
    }
    return { start, end, text, offsets, startTime, duration: endTime - startTime };
  });
}

function changeRawStatements(state, body) {
  if (state?.mode !== 'raw' || state.recording || body.revision !== state.revision)
    return { status: 409, error: 'stale_review' };
  const cut = body.cut;
  if (!Number.isSafeInteger(cut) || cut <= 0 || cut >= state.words.length)
    return { status: 400, error: 'invalid_review' };
  const cuts = new Set(state.cuts ?? suggestedCuts(state.words));
  if (body.action === 'split-raw') cuts.add(cut);
  else cuts.delete(cut);
  state.cuts = [...cuts].sort((a, b) => a - b);
  state.revision++;
  return { status: 200 };
}

module.exports = { ensureTranscriptionSection, rawStatements, changeRawStatements };
