'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const { openAudiopsy } = require('./audiopsy-stream');
const { openAudiopsyFile } = require('./audiopsy-file');
const { createBuffer } = require('./transcription-buffer');
const { active, client } = require('./transcription-api');
const { reviewContributions, transcriptionView, REVIEW_ACTIONS } = require('./transcription-review');
const { loadExperiment } = require('./experiment');
const { addMark, ensureTranscriptionSection, inputSectionId, rawStatements, publishProposals, assignSpeakers,
  closeInput, recoverInput } = require('./transcription-section');
const { readVoices, swapVoices, speakerOrder, recognizeSpeakers, learnVoices } = require('./voices');
const sessions = new Map();

function attachRecording(ws, { file, boardId, authorized, participants, connect = openAudiopsy,
  connectFile = openAudiopsyFile, reconstruct = (input, options) => client.reconstruct(input, options),
  experiment, withStore = () => {} }) {
  const send = data => { if (ws.readyState === 1) ws.send(JSON.stringify(data)); };
  const audio = file.replace(/\.json$/, '.pcm');
  let previous;
  try { if (fs.existsSync(file)) previous = recoverInput(JSON.parse(fs.readFileSync(file, 'utf8'))); }
  catch { ws.close(4009, 'recording exists'); return; }
  if (sessions.size || active.has(file) || (fs.existsSync(audio) && !previous) || (previous && previous.mode !== 'raw')) {
    ws.close(4009, 'recording exists'); return;
  }
  let settings, buffer, rawOnly = false;
  let stream, fd, state, finished = false, processing = null, ending = false;
  let timeOffset = 0, wordOffset = 0, byteOffset = 0, knownVoices = {}, order, publishError = null, cancelled = false;
  const save = () => {
    fs.writeFileSync(file + '.tmp', JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  };
  // A board that is full must not end the recording: words and audio are kept, the cards follow when there is room.
  function publish() {
    try {
      publishError = null;
      if (withStore(store => publishProposals(state, store, boardId))) save();
    } catch (error) {
      console.error('Proposals could not be stored: ' + error.message);
      publishError = 'Proposals could not be stored';
    }
  }
  function speakersDetected(event) {
    if (finished) return;
    if (!order && state.source === 'file') {
      const found = recognizeSpeakers(event.voices, knownVoices);
      order = found.order;
      // The speaker numbers of a file mean nothing outside of it. Tell people when only their order was assumed.
      state.inputs.at(-1).speakers = found.sure ? 'recognized' : 'assumed';
    }
    order ||= speakerOrder(knownVoices);
    if (assignSpeakers(state, event, order)) {
      state.revision++;
      save();
      publish();
      send({ type: 'speakers' });
    }
    if (!event.voices) return;
    const seconds = { a: 0, b: 0 };
    for (let i = wordOffset; i < (state.speakersTo ?? wordOffset); i++)
      seconds[state.speakers[i]] += state.words[i][3] - state.words[i][2];
    learnVoices(file, event.voices, order, seconds);
  }
  let processTimer;
  sessions.set(boardId, {
    access(store, method, body, actor) {
      if (method === 'GET') {
        ensureTranscriptionSection(state, store, boardId);
        return transcriptionView(state, { busy: !!processing, recording: true, store });
      }
      if (state?.detected && state.source === 'microphone' && body.action === 'swap-voices') {
        swapVoices(file);
        order = [...(order || speakerOrder(knownVoices))].reverse();
        // All words of this recording, so the boundaries between cards stay where they are.
        const other = { a: 'b', b: 'a' };
        for (let i = wordOffset; i < (state.speakersTo ?? 0); i++) state.speakers[i] = other[state.speakers[i]] ?? null;
        state.revision++;
        save();
        return transcriptionView(state, { recording: true });
      }
      if (!state || rawOnly || !REVIEW_ACTIONS.has(body.action)) return { status: 409, error: 'recording_active' };
      const result = reviewContributions(state, store, boardId, body);
      if (result.status !== 200) return result;
      buffer.replaceCards(state.cards);
      save();
      return transcriptionView(state, { busy: !!processing, recording: true });
    }
  });
  function persistBuffer() {
    const snap = buffer.snapshot();
    state.words = snap.words;
    state.cards = snap.cards;
    if (!rawOnly) {
      state.error = snap.error;
      state.metrics = snap.metrics;
    }
    state.revision++;
    save();
  }
  function kick(force = false) {
    if (processing) return processing;
    processing = (async () => {
      while (await buffer.process({ force })) {
        persistBuffer();
        send({ type: 'buffer', cards: state.cards });
      }
      persistBuffer();
    })().finally(() => { processing = null; });
    return processing;
  }
  // A file that failed or was cancelled leaves nothing behind, so it can be tried again in the same place.
  function rollBack() {
    fs.ftruncateSync(fd, byteOffset);
    fs.closeSync(fd);
    fd = undefined;
    if (previous) {
      state = { ...previous, revision: state.revision + 1, recording: false };
      save();
    } else {
      for (const leftover of [file, audio]) fs.rmSync(leftover, { force: true });
      state = null;
    }
  }
  async function finish(error = null) {
    if (finished) return;
    finished = true;
    if (cancelled) error = null;
    clearTimeout(startTimer);
    clearTimeout(processTimer);
    clearInterval(keepAlive);
    try {
      if (rawOnly && state?.source === 'file' && fd !== undefined && (error || cancelled) &&
          state.words.length === wordOffset) {
        rollBack();
        send({ type: 'end', error, cancelled });
        return;
      }
      if (fd !== undefined) { fs.closeSync(fd); fd = undefined; }
      if (state) {
        if (state.inputs) state.inputs.at(-1).audioEnd = state.audioBytes / (2 * state.sampleRate);
        await processing?.catch(() => { state.error = 'Reconstruction failed'; });
        if (!rawOnly) {
          if (!error) await kick(true).catch(() => { state.error = 'Reconstruction failed'; });
          if (!state.error && state.words.length && state.cards.at(-1)?.wordEnd !== state.words.at(-1)[0])
            state.error = 'Unprocessed transcript words remain';
        } else if (state.inputStart !== undefined) {
          closeInput(state);
        }
        state.recording = false;
        if (rawOnly) publish();
        state.error = error || state.error || publishError;
        save();
      }
      send({ type: 'end', error: state?.error || error });
    } catch { send({ type: 'error', error: 'Recording persistence failed' }); }
    finally { sessions.delete(boardId); ws.close(); }
  }
  const startTimer = setTimeout(() => { void finish('Start timeout'); }, 10000);
  // Transcribing a file can take minutes without any message; proxies close silent connections.
  const keepAlive = setInterval(() => ws.ping?.(), 25000).unref();
  ws.on('error', () => { if (stream) stream.abort(); else void finish('Browser error'); });
  ws.on('close', () => {
    if (stream && !ending && !finished && state?.source === 'file') {
      // Only a part of the file has arrived.
      cancelled = true;
      stream.abort();
    } else if (stream && !ending && !finished) {
      ending = true;
      try { stream.end(); } catch { stream.abort(); }
    } else if (!stream) void finish('Browser disconnected');
  });
  ws.on('message', (raw, binary) => {
    if (finished) return;
    try {
      if (!authorized()) throw new Error('Access revoked');
      if (binary) {
        if (!stream || ending || fd === undefined) throw new Error('Recording not ready');
        if (state.audioBytes + raw.length > 512 * 1024 * 1024) throw new Error('Audio quota reached');
        stream.sendAudio(raw);
        fs.writeFileSync(fd, raw);
        state.audioBytes += raw.length;
        return;
      }
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'start' && !stream) {
        clearTimeout(startTimer);
        rawOnly = msg.mode === 'raw';
        if (msg.mode !== undefined && !rawOnly) throw new Error('Invalid recording mode');
        if (rawOnly && !['microphone', 'file'].includes(msg.source)) throw new Error('Invalid audio source');
        if (!Number.isInteger(msg.sampleRate) || msg.sampleRate < 8000 || msg.sampleRate > 96000)
          throw new Error('Invalid sample rate');
        if (previous && (!rawOnly || previous.sampleRate !== msg.sampleRate || !fs.existsSync(audio)))
          throw new Error('The previous recording cannot be continued with this audio format');
        // Raw transcription must work without Ollama or an experiment configuration.
        if (!rawOnly) settings = experiment || loadExperiment();
        if (!rawOnly)
          buffer = createBuffer({ ...settings, participants, reconstruct: input => reconstruct(input, settings) });
        const connectSource = rawOnly && msg.source === 'file' ? connectFile : connect;
        knownVoices = rawOnly ? readVoices(file) : {};
        stream = connectSource({ sampleRate: msg.sampleRate,
          voices: speakerOrder(knownVoices).flatMap(person => knownVoices[person] ? [knownVoices[person]] : []) });
        fd = fs.openSync(audio, previous ? 'a' : 'wx', 0o600);
        const base = previous || { id: rawOnly ? inputSectionId(boardId) : crypto.randomUUID(),
          words: [], cards: [], revision: 0 };
        const audioBytes = fs.fstatSync(fd).size;
        wordOffset = base.words.length;
        byteOffset = audioBytes;
        timeOffset = audioBytes / (2 * msg.sampleRate);
        state = { ...base, revision: base.revision + (previous ? 1 : 0),
          error: null, recording: true, sampleRate: msg.sampleRate, audioBytes,
          ...(rawOnly ? { mode: 'raw', source: msg.source, inputStart: wordOffset,
            cuts: rawStatements({ ...base, recording: false }).map(s => s.end),
            speakersTo: undefined,
            awaitingSpeakers: process.env.AUDIOPSY_DIARIZATION !== '0' || undefined,
            // The boundary reviewer starts here and never joins separate recordings.
            reviewedTo: base.reviewedTo ?? wordOffset,
            fixedCuts: [...(base.fixedCuts || []), ...(wordOffset ? [wordOffset] : [])],
            fileName: msg.source === 'file' && typeof msg.fileName === 'string' ? msg.fileName.slice(0, 255) : undefined
          } : { experiment: settings }) };
        if (rawOnly) {
          const inputs = base.inputs ? [...base.inputs] : [];
          if (!base.inputs && Number.isFinite(base.clock)) inputs.push({
            wordStart: base.clockFrom ?? 0, audioStart: 0, recordedAt: base.clock
          });
          inputs.push({ id: typeof msg.inputId === 'string' && /^[\w-]{1,64}$/.test(msg.inputId) ? msg.inputId : crypto.randomUUID(),
            source: msg.source, ...(state.fileName ? { fileName: state.fileName } : {}),
            wordStart: wordOffset, audioStart: timeOffset,
            recordedAt: msg.source === 'file' && Number.isSafeInteger(msg.recordedAt) &&
              msg.recordedAt >= 0 && msg.recordedAt < 8640000000000000 ? msg.recordedAt : null });
          state.inputs = inputs;
          if (msg.source === 'file') delete state.clock;
        }
        save();
        stream.events.on('ready', () => {
          if (rawOnly && msg.source === 'microphone') {
            state.clock = Date.now() - timeOffset * 1000; // wall clock at audio time zero
            state.clockFrom = wordOffset;
            state.inputs.at(-1).recordedAt = state.clock + timeOffset * 1000;
          } else if (rawOnly) delete state.clock;
          if (rawOnly) save();
          send({ type: 'ready', wordOffset });
        });
        stream.events.on('partial', text => send({ type: 'partial', text }));
        stream.events.on('speakers', event => { if (rawOnly) speakersDetected(event); });
        stream.events.on('final', event => {
          if (finished) return;
          if (rawOnly) {
            const words = event.words.map(([i, text, start, end, p]) =>
              [i + wordOffset, text, start + timeOffset, end + timeOffset, p]);
            state.words.push(...words);
            state.revision++;
            save();
            publish();
            send({ type: 'final', words });
            return;
          }
          buffer.append(event.words);
          persistBuffer();
          send(event);
          if (!rawOnly && !processTimer) processTimer = setTimeout(() => {
            processTimer = undefined;
            if (!finished) void kick().catch(() => stream.abort());
          }, settings.intervalSeconds * 1000);
        });
        stream.events.on('end', () => { void finish(); });
        stream.events.on('failure', error => { void finish(error); });
      } else if (msg.type === 'mark' && stream && rawOnly) {
        if (addMark(state, msg.kind, state.audioBytes / (2 * state.sampleRate))) {
          state.revision++;
          save();
        }
      } else if (msg.type === 'cancel' && stream && state?.source === 'file') {
        cancelled = true;
        stream.abort();
      } else if (msg.type === 'end' && stream && !ending) {
        ending = true; stream.end();
      } else throw new Error('Invalid recording command');
    } catch (error) {
      void finish(error.message);
      if (stream) stream.abort();
    }
  });
}
module.exports = { attachRecording, sessions };

