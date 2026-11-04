import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RATE, segment, toWav } from '../scripts/segment.mjs';

function signal(parts) {
  const samples = new Int16Array(parts.reduce((total, [seconds]) => total + seconds * RATE, 0));
  let offset = 0;
  for (const [seconds, amplitude] of parts) {
    for (let i = 0; i < seconds * RATE; i += 1) samples[offset + i] = amplitude * Math.sin(i / 7);
    offset += seconds * RATE;
  }
  return samples;
}

test('cuts at a pause after the minimum length', () => {
  const chunks = segment(signal([[7, 8000], [1, 0], [10, 8000], [1, 0], [10, 8000]]));
  assert.equal(chunks.length, 3);
  assert.ok(Math.abs(chunks[0].endSeconds - 7.2) < 0.5);
  assert.ok(chunks[1].startSeconds >= 8);
});

test('forces a cut at the maximum length without pauses', () => {
  const chunks = segment(signal([[60, 8000]]));
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((chunk) => chunk.endSeconds - chunk.startSeconds <= 25.1));
});

test('merges a short final chunk into the previous one', () => {
  const chunks = segment(signal([[10, 8000], [1, 0], [3, 8000]]));
  assert.equal(chunks.length, 1);
  assert.ok(chunks[0].endSeconds > 13);
});

test('toWav writes a valid 16 kHz mono header', () => {
  const wav = toWav(new Int16Array(100));
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(24), RATE);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.length, 44 + 200);
});
