'use strict';
const fs = require('node:fs');
const { Readable } = require('node:stream');

function pcmWavHeader(rate, bytes) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(bytes + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(bytes, 40);
  return header;
}

const { segments } = require('./merge');

// A WAV view over the original mono PCM16 file. Word intervals are inclusive. A joined card may consist of several
// parts of the recording; they are played one after the other.
function openClip(buddyFile, store, boardId, cardId) {
  if (!/^[A-Za-z0-9_-]+$/.test(cardId)) return null;
  const card = store.get('items/' + cardId);
  const sources = card?.type === 'card' && card.bid === boardId ? segments(card.source) : [];
  if (!sources.length || !sources.every(s => Number.isSafeInteger(s.wordStart) && s.wordStart >= 0 &&
      Number.isSafeInteger(s.wordEnd) && s.wordEnd >= s.wordStart)) return null;
  const file = buddyFile.replace(/\.buddy\.json$/, '.transcription.json');
  let fd;
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    const rate = state.sampleRate;
    if (typeof state.id !== 'string' || !Number.isInteger(rate) || rate < 8000 || rate > 96000 || !Array.isArray(state.words)) return null;
    fd = fs.openSync(file.replace(/\.json$/, '.pcm'), 'r');
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return null;
    // The real file size is authoritative, even if metadata lagged a PCM write.
    const samples = Math.floor(stat.size / 2);
    const parts = [];
    for (const source of sources) {
      if (source.recordingId !== state.id || source.wordEnd >= state.words.length) return null;
      let first = Infinity, last = -Infinity;
      for (let i = source.wordStart; i <= source.wordEnd; i++) {
        const w = state.words[i];
        if (!Array.isArray(w) || w[0] !== i || !Number.isFinite(w[2]) ||
            !Number.isFinite(w[3]) || w[2] < 0 || w[3] < w[2]) return null;
        first = Math.min(first, w[2]);
        last = Math.max(last, w[3]);
      }
      if (first >= samples / rate) return null;
      const start = Math.min(samples, Math.floor(Math.max(0, first - 0.5) * rate)) * 2;
      const end = Math.min(samples, Math.ceil((last + 0.5) * rate)) * 2;
      if (end > start) parts.push({ start, bytes: end - start });
    }
    const bytes = parts.reduce((n, p) => n + p.bytes, 0);
    if (bytes <= 0 || bytes > 0xffffffff - 36) return null;
    const header = pcmWavHeader(rate, bytes);
    const clip = { fd, header, start: parts[0].start, bytes, parts };
    fd = undefined; // ownership passes to the HTTP response
    return clip;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// the bytes from..to of the joined parts, as they lie in the file
async function* readParts(clip, from, to) {
  let at = 0;
  for (const p of clip.parts) {
    const s = Math.max(from, at), e = Math.min(to, at + p.bytes - 1);
    if (s <= e) yield* fs.createReadStream(null, { fd: clip.fd, autoClose: false, start: p.start + s - at, end: p.start + e - at });
    at += p.bytes;
  }
}

// A single HTTP byte range is sufficient for browser media loading and seeking.
function byteRange(value, size) {
  if (value === undefined) return { start: 0, end: size - 1 };
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) return null;
  return { start, end };
}

function sendClip(req, res, clip) {
  const size = clip.header.length + clip.bytes;
  const range = byteRange(req.headers.range, size);
  const headers = {
    'content-type': 'audio/wav',
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    'accept-ranges': 'bytes'
  };
  if (!range) {
    fs.closeSync(clip.fd);
    res.writeHead(416, { ...headers, 'content-range': 'bytes */' + size });
    return res.end();
  }
  const { start, end } = range;
  headers['content-length'] = end - start + 1;
  if (req.headers.range !== undefined) headers['content-range'] = `bytes ${start}-${end}/${size}`;
  res.writeHead(req.headers.range === undefined ? 200 : 206, headers);
  const headerSize = clip.header.length;
  if (req.method === 'HEAD' || end < headerSize) {
    fs.closeSync(clip.fd);
    return res.end(req.method === 'HEAD' ? undefined : clip.header.subarray(start, end + 1));
  }
  const stream = Readable.from(readParts(clip, Math.max(0, start - headerSize), end - headerSize), { objectMode: false });
  stream.on('close', () => fs.close(clip.fd, () => {}));
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy());
  if (start < headerSize) res.write(clip.header.subarray(start));
  stream.pipe(res);
}

module.exports = { openClip, sendClip, pcmWavHeader };
