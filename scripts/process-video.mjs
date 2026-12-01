import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { startBackend, stopBackend } from './backend.mjs';
import { choosePlan, detect, setModelDir } from './env.mjs';
import { createFfmpeg, extractAudio, hasVideoStream, jpegSize, takeScreenshot } from './media.mjs';
import { buildMarkdown } from './report.mjs';
import { RATE, segment } from './segment.mjs';
import { planTimeline } from './timeline.mjs';
import { measuredTokens, skillTokens } from './tokens.mjs';
import { LOCAL_URL, OPENAI_URL, transcribe } from './transcribe.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    model: { type: 'string', default: 'local' },
    language: { type: 'string', default: 'pt' },
    'shot-offset': { type: 'string', default: '1' },
    'shot-interval': { type: 'string' },
    'max-shots': { type: 'string', default: '60' },
    'model-dir': { type: 'string' },
    'audio-only': { type: 'boolean', default: false },
  },
});
setModelDir(values['model-dir']);

const DEFAULT_MAX_SHOTS = 60;

const log = (message) => process.stderr.write(`${message}\n`);

const video = positionals[0] ? path.resolve(positionals[0]) : null;
if (!video || !fs.existsSync(video)) {
  log('usage: node process-video.mjs <video> [--out dir] [--model local|openai] [--language pt] [--shot-offset 1] [--shot-interval s] [--max-shots 60] [--model-dir dir] [--audio-only]');
  process.exit(1);
}
if (!['local', 'openai'].includes(values.model)) {
  log('--model must be local or openai');
  process.exit(1);
}

const videoDir = path.dirname(video);
const videoName = path.basename(video);
const outDir = path.resolve(values.out ?? path.join(videoDir, `${path.parse(video).name}-transcript`));
const printsDir = path.join(outDir, 'prints');
const workDir = path.join(outDir, '.work');
const shotOffset = Number(values['shot-offset']);
const shotInterval = values['shot-interval'] === undefined ? null : Number(values['shot-interval']);
const rawMaxShots = values['max-shots'].trim();
const parsedMaxShots = rawMaxShots === '' ? Number.NaN : Number(rawMaxShots);
const maxShots = parsedMaxShots >= 0 ? Math.floor(parsedMaxShots) : DEFAULT_MAX_SHOTS;
if (maxShots === 0 && values['shot-interval'] !== undefined) {
  log('--max-shots 0 takes no screenshots, so --shot-interval has no effect');
}
if (!(shotOffset >= 0) || !(shotInterval === null || shotInterval >= 0)) {
  log('--shot-offset and --shot-interval must be numbers >= 0');
  process.exit(1);
}

const env = await detect();
const plan = choosePlan(env, values.model);
if (plan.problems.length > 0) {
  plan.problems.forEach((problem) => log(`blocked: ${problem}`));
  process.exit(2);
}

fs.mkdirSync(workDir, { recursive: true });

let handle = null;
const shutdown = () => {
  stopBackend(handle);
  fs.rmSync(workDir, { recursive: true, force: true });
};
process.on('SIGINT', () => {
  shutdown();
  process.exit(130);
});
process.on('SIGTERM', () => {
  shutdown();
  process.exit(143);
});

try {
  log(`backend: ${plan.backend}, ffmpeg: ${plan.ffmpeg}`);
  handle = await startBackend(plan, { videoDir, outDir });

  const ffmpeg = createFfmpeg({
    mode: plan.ffmpeg,
    containerId: handle.kind === 'docker' ? handle.containerId : undefined,
    mounts: [
      { host: videoDir, container: '/in', readOnly: true },
      { host: outDir, container: '/out' },
    ],
  });

  const samples = extractAudio(ffmpeg, video, path.join(workDir, 'audio.pcm'));
  const duration = samples.length / RATE;
  const hasVideo = hasVideoStream(ffmpeg, video);
  const audioOnly = values['audio-only'] || maxShots === 0 || !hasVideo;
  if (audioOnly) log('no screenshots: transcript only');
  const chunks = segment(samples);
  log(`${chunks.length} segments`);

  const url = values.model === 'openai' ? OPENAI_URL : LOCAL_URL;
  const apiKey = values.model === 'openai' ? process.env.OPENAI_API_KEY : undefined;
  const segments = await transcribe(chunks, { url, language: values.language, apiKey }, (done, total) =>
    log(`transcribed ${done}/${total}`),
  );

  let timeline = segments;
  let imageNames = null;
  if (!audioOnly) {
    timeline = planTimeline(segments, duration, { offset: shotOffset, interval: shotInterval, maxShots });
    imageNames = timeline.map((_, index) => `${String(index + 1).padStart(3, '0')}.jpg`);
    fs.mkdirSync(printsDir, { recursive: true });
    timeline.forEach((entry, index) => {
      takeScreenshot(ffmpeg, video, entry.shotAt.toFixed(2), path.join(printsDir, imageNames[index]));
    });
  }
  const shotSizes = (imageNames ?? []).map((name) => jpegSize(fs.readFileSync(path.join(printsDir, name))));

  const meta = { videoName, duration, language: values.language, hasVideo };
  const tokens = measuredTokens({
    markdown: buildMarkdown(timeline, imageNames, meta),
    shotSizes,
    durationSeconds: duration,
    skillTokens: skillTokens(),
  });
  fs.writeFileSync(path.join(outDir, 'transcricao.md'), buildMarkdown(timeline, imageNames, { ...meta, tokens }));
  fs.writeFileSync(path.join(outDir, 'segments.json'), JSON.stringify(segments, null, 2));

  console.log(
    JSON.stringify({
      outDir,
      markdown: path.join(outDir, 'transcricao.md'),
      prints: audioOnly ? null : printsDir,
      audioOnly,
      segments: segments.length,
      screenshots: shotSizes.length,
      durationSeconds: Math.round(duration * 10) / 10,
      tokenEstimate: tokens,
    }),
  );
} finally {
  shutdown();
}
