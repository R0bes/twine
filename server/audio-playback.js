'use strict';
const fs = require('node:fs');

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

// A WAV view over the original mono PCM16 file. Word intervals are inclusive.
function openClip(buddyFile, store, boardId, cardId) {
  if (!/^[A-Za-z0-9_-]+$/.test(cardId)) return null;
  const card = store.get('items/' + cardId);
  const source = card?.source;
  if (card?.type !== 'card' || card.bid !== boardId || !source ||
      !Number.isSafeInteger(source.wordStart) || source.wordStart < 0 ||
      !Number.isSafeInteger(source.wordEnd) || source.wordEnd < source.wordStart) return null;
  const file = buddyFile.replace(/\.buddy\.json$/, '.transcription.json');
  let fd;
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    const rate = state.sampleRate;
    if (typeof state.id !== 'string' || state.id !== source.recordingId ||
        !Number.isInteger(rate) || rate < 8000 || rate > 96000 ||
        !Array.isArray(state.words) || source.wordEnd >= state.words.length) return null;
    let first = Infinity, last = -Infinity;
    for (let i = source.wordStart; i <= source.wordEnd; i++) {
      const w = state.words[i];
      if (!Array.isArray(w) || w[0] !== i || !Number.isFinite(w[2]) ||
          !Number.isFinite(w[3]) || w[2] < 0 || w[3] < w[2]) return null;
      first = Math.min(first, w[2]);
      last = Math.max(last, w[3]);
    }
    fd = fs.openSync(file.replace(/\.json$/, '.pcm'), 'r');
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return null;
    // The real file size is authoritative, even if metadata lagged a PCM write.
    const samples = Math.floor(stat.size / 2);
    if (first >= samples / rate) return null;
    const start = Math.min(samples, Math.floor(Math.max(0, first - 0.5) * rate)) * 2;
    const end = Math.min(samples, Math.ceil((last + 0.5) * rate)) * 2;
    const bytes = end - start;
    if (bytes <= 0 || bytes > 0xffffffff - 36) return null;
    const header = pcmWavHeader(rate, bytes);
    const clip = { fd, header, start, bytes };
    fd = undefined; // ownership passes to the HTTP response
    return clip;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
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
  const stream = fs.createReadStream(null, {
    fd: clip.fd,
    start: clip.start + Math.max(0, start - headerSize),
    end: clip.start + end - headerSize
  });
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy());
  if (start < headerSize) res.write(clip.header.subarray(start));
  stream.pipe(res);
}

module.exports = { openClip, sendClip, pcmWavHeader };
