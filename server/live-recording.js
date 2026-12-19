'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const { openAudiopsy } = require('./audiopsy-stream');
const { openAudiopsyFile } = require('./audiopsy-file');
const { createBuffer } = require('./transcription-buffer');
const { active, client } = require('./transcription-api');
const { reviewContributions, transcriptionView, REVIEW_ACTIONS } = require('./transcription-review');
const { loadExperiment } = require('./experiment');
const { ensureTranscriptionSection } = require('./transcription-section');
const sessions = new Map();

function attachRecording(ws, { file, boardId, authorized, participants, connect = openAudiopsy,
  connectFile = openAudiopsyFile, reconstruct = (input, options) => client.reconstruct(input, options),
  experiment }) {
  const send = data => { if (ws.readyState === 1) ws.send(JSON.stringify(data)); };
  if (sessions.size || active.has(file) || fs.existsSync(file) || fs.existsSync(file.replace(/\.json$/, '.pcm'))) {
    ws.close(4009, 'recording exists'); return;
  }
  let settings, buffer, rawOnly = false;
  let stream, fd, state, finished = false, processing = null, ending = false;
  const audio = file.replace(/\.json$/, '.pcm');
  const save = () => {
    fs.writeFileSync(file + '.tmp', JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  };
  let processTimer;
  sessions.set(boardId, {
    access(store, method, body) {
      if (method === 'GET') {
        ensureTranscriptionSection(state, store, boardId);
        return transcriptionView(state, { busy: !!processing, recording: true });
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
  async function finish(error = null) {
    if (finished) return;
    finished = true;
    clearTimeout(startTimer);
    clearTimeout(processTimer);
    try {
      if (fd !== undefined) { fs.closeSync(fd); fd = undefined; }
      if (state) {
        await processing?.catch(() => { state.error = 'Reconstruction failed'; });
        if (!rawOnly) {
          if (!error) await kick(true).catch(() => { state.error = 'Reconstruction failed'; });
          if (!state.error && state.words.length && state.cards.at(-1)?.wordEnd !== state.words.at(-1)[0])
            state.error = 'Unprocessed transcript words remain';
        }
        state.recording = false;
        state.error = error || state.error;
        save();
      }
      send({ type: 'end', error: state?.error || error });
    } catch { send({ type: 'error', error: 'Recording persistence failed' }); }
    finally { sessions.delete(boardId); ws.close(); }
  }
  const startTimer = setTimeout(() => { void finish('Start timeout'); }, 10000);
  ws.on('error', () => { if (stream) stream.abort(); else void finish('Browser error'); });
  ws.on('close', () => {
    if (stream && !ending && !finished) {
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
        // Raw transcription must work without Ollama or an experiment configuration.
        if (!rawOnly) settings = experiment || loadExperiment();
        buffer = createBuffer({ ...settings, participants, reconstruct: input => reconstruct(input, settings) });
        const connectSource = rawOnly && msg.source === 'file' ? connectFile : connect;
        stream = connectSource({ sampleRate: msg.sampleRate });
        fd = fs.openSync(audio, 'wx', 0o600);
        state = { id: crypto.randomUUID(), words: [], cards: [], revision: 0,
          error: null, recording: true, sampleRate: msg.sampleRate, audioBytes: 0,
          ...(rawOnly ? { mode: 'raw', source: msg.source,
            ...(msg.source === 'file' && typeof msg.fileName === 'string' ? { fileName: msg.fileName.slice(0, 255) } : {})
          } : { experiment: settings }) };
        save();
        stream.events.on('ready', () => send({ type: 'ready' }));
        stream.events.on('partial', text => send({ type: 'partial', text }));
        stream.events.on('segment', () => send({ type: 'segment' }));
        stream.events.on('final', event => {
          if (finished) return;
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
      } else if (msg.type === 'segment' && stream?.segment && !ending) {
        stream.segment();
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
