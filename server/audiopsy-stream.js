'use strict';
const WebSocket = require('ws');
const { EventEmitter } = require('node:events');

// A Twine conversation always has two people; knowing the number makes the detection reliable.
const DIARIZATION = { diarize: true, num_speakers: 2 };

function audiopsyWords(source, index, offset = 0) {
  return source.map((w, i) => {
    if (typeof w.word !== 'string' || !Number.isFinite(w.start) ||
        !Number.isFinite(w.end) || w.start < 0 || w.end < w.start ||
        !(w.probability == null || (Number.isFinite(w.probability) &&
          w.probability >= 0 && w.probability <= 1)))
      throw new Error('Invalid final word');
    return [index + i, w.word, offset + w.start, offset + w.end, w.probability ?? null];
  });
}

function openAudiopsy({ url = process.env.AUDIOPSY_URL || 'http://127.0.0.1:9500',
  token = process.env.AUDIOPSY_API_TOKEN?.trim(),
  model = process.env.AUDIOPSY_MODEL,
  diarize = process.env.AUDIOPSY_DIARIZATION !== '0',
  language = 'de', sampleRate = 48000, Socket = WebSocket } = {}) {
  if (!token) throw new Error('Set AUDIOPSY_API_TOKEN in the Twine server environment');
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 96000)
    throw new Error('Invalid sample rate');
  const endpoint = new URL(url);
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(endpoint.protocol))
    throw new Error('Invalid Audiopsy URL');
  endpoint.protocol = ['https:', 'wss:'].includes(endpoint.protocol) ? 'wss:' : 'ws:';
  endpoint.pathname = '/ws/stream';
  endpoint.search = '';
  endpoint.hash = '';
  const events = new EventEmitter();
  const socket = new Socket(endpoint.toString(), {
    headers: { Authorization: 'Bearer ' + token }, handshakeTimeout: 10000,
    maxPayload: 2 * 1024 * 1024
  });
  let ready = false, ending = false, ended = false, index = 0, bytes = 0;
  let timer = setTimeout(() => fail('Audiopsy start timeout'), 30000);
  function fail(message) {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    socket.terminate();
    events.emit('failure', message);
  }
  socket.on('open', () => socket.send(JSON.stringify({
    type: 'start', language, model, sample_rate: sampleRate, ...(diarize ? DIARIZATION : {})
  })));
  socket.on('message', (raw, binary) => {
    if (ended) return;
    try {
      if (binary) throw new Error('Unexpected binary response');
      const event = JSON.parse(raw.toString());
      if (event.type === 'session_started') {
        if (ready) throw new Error('Duplicate session start');
        clearTimeout(timer);
        ready = true;
        events.emit('ready', event);
      } else if (event.type === 'partial') {
        events.emit('partial', String(event.text || ''));
      } else if (event.type === 'final') {
        if (!ready || !Array.isArray(event.words)) throw new Error('Invalid final event');
        const words = audiopsyWords(event.words, index);
        index += words.length;
        events.emit('final', { type: 'final', words });
      } else if (event.type === 'speakers') {
        events.emit('speakers', event.words);
      } else if (event.type === 'session_ended') {
        ended = true;
        clearTimeout(timer);
        events.emit('end', event);
        socket.close();
      } else if (event.type === 'error') fail('Audiopsy reported a stream error');
    } catch (error) { fail(error.message); }
  });
  socket.on('error', () => fail('Audiopsy connection failed'));
  socket.on('unexpected-response', (request, response) => {
    const rejected = response.statusCode === 401 || response.statusCode === 403;
    fail(rejected ? 'Audiopsy rejected the configured client token' : 'Audiopsy connection failed');
  });
  socket.on('close', () => { if (!ended) fail('Audiopsy disconnected before session end'); });
  function sendAudio(pcm) {
    if (!ready || ending || ended) throw new Error('Stream is not accepting audio');
    if (!Buffer.isBuffer(pcm) || !pcm.length || pcm.length % 2 || pcm.length > 262144)
      throw new Error('Invalid PCM16 chunk');
    if (socket.bufferedAmount > 1048576) throw new Error('Audio backpressure limit');
    bytes += pcm.length;
    socket.send(pcm, { binary: true }, error => { if (error) fail('Audio send failed'); });
  }
  return { events, sendAudio, end() {
    if (!ready || ending || ended) throw new Error('Stream cannot end');
    ending = true;
    timer = setTimeout(() => fail('Audiopsy finalization timeout'),
      120000 + bytes / (2 * sampleRate) * 500); // speaker detection grows with the recording
    socket.send(JSON.stringify({ type: 'end' }));
  }, abort() { fail('Recording aborted'); } };
}
module.exports = { openAudiopsy, audiopsyWords, DIARIZATION };
