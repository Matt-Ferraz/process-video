export const RATE = 16000;
const FRAME = 1600;
const FRAMES_PER_SECOND = 10;
const MIN_CHUNK_SECONDS = 6;
const MAX_CHUNK_SECONDS = 25;
const PAUSE_FRAMES = 4;
const MIN_LAST_CHUNK_SECONDS = 8;

function frameEnergy(samples) {
  const frames = Math.floor(samples.length / FRAME);
  return Array.from({ length: frames }, (_, frame) => {
    let sum = 0;
    for (let i = frame * FRAME; i < (frame + 1) * FRAME; i += 1) sum += (samples[i] / 32768) ** 2;
    return Math.sqrt(sum / FRAME);
  });
}

function silenceThreshold(energy) {
  const sorted = [...energy].sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.9)] ?? 0.05;
  return Math.max(0.004, loud * 0.08);
}

export function segment(samples) {
  const energy = frameEnergy(samples);
  const threshold = silenceThreshold(energy);
  const quiet = energy.map((value) => value < threshold);
  const frames = energy.length;
  const chunks = [];
  let start = 0;
  while (start < frames && quiet[start]) start += 1;
  let cursor = start;
  while (cursor < frames) {
    const seconds = (cursor - start) / FRAMES_PER_SECOND;
    let run = 0;
    for (let k = cursor; k > cursor - PAUSE_FRAMES && k >= 0; k -= 1) if (quiet[k]) run += 1;
    const atPause = run === PAUSE_FRAMES;
    if (
      (seconds >= MIN_CHUNK_SECONDS && atPause) ||
      seconds >= MAX_CHUNK_SECONDS ||
      cursor === frames - 1
    ) {
      chunks.push({ from: start, to: cursor + 1 });
      start = cursor + 1;
      while (start < frames && quiet[start]) start += 1;
      cursor = start;
    } else {
      cursor += 1;
    }
  }
  if (chunks.length > 1) {
    const last = chunks[chunks.length - 1];
    if ((last.to - last.from) / FRAMES_PER_SECOND < MIN_LAST_CHUNK_SECONDS) {
      chunks[chunks.length - 2].to = last.to;
      chunks.pop();
    }
  }
  return chunks.map(({ from, to }) => ({
    startSeconds: from / FRAMES_PER_SECOND,
    endSeconds: to / FRAMES_PER_SECOND,
    samples: samples.subarray(Math.max(0, from * FRAME - 3200), Math.min(samples.length, to * FRAME + 3200)),
  }));
}

export function toWav(samples) {
  const pcm = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}
