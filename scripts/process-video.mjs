import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { startBackend, stopBackend } from './backend.mjs';
import { choosePlan, detect } from './env.mjs';
import { createFfmpeg, extractAudio, takeScreenshot } from './media.mjs';
import { buildHtml, buildMarkdown } from './report.mjs';
import { RATE, segment } from './segment.mjs';
import { planTimeline } from './timeline.mjs';
import { estimateTokens } from './tokens.mjs';
import { LOCAL_URL, OPENAI_URL, transcribe } from './transcribe.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    model: { type: 'string', default: 'local' },
    language: { type: 'string', default: 'pt' },
    'shot-offset': { type: 'string', default: '1' },
    'shot-interval': { type: 'string', default: '5' },
    'no-html': { type: 'boolean', default: false },
  },
});

const log = (message) => process.stderr.write(`${message}\n`);

const video = positionals[0] ? path.resolve(positionals[0]) : null;
if (!video || !fs.existsSync(video)) {
  log('usage: node process-video.mjs <video> [--out dir] [--model local|openai] [--language pt] [--shot-offset 1]');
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
const shotInterval = Number(values['shot-interval']);
if (!(shotOffset >= 0) || !(shotInterval >= 0)) {
  log('--shot-offset and --shot-interval must be numbers >= 0');
  process.exit(1);
}

const env = await detect();
const plan = choosePlan(env, values.model);
if (plan.problems.length > 0) {
  plan.problems.forEach((problem) => log(`blocked: ${problem}`));
  process.exit(2);
}

fs.mkdirSync(printsDir, { recursive: true });
fs.mkdirSync(workDir, { recursive: true });

let handle = null;
const shutdown = () => stopBackend(handle);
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
  const chunks = segment(samples);
  log(`${chunks.length} segments`);

  const url = values.model === 'openai' ? OPENAI_URL : LOCAL_URL;
  const apiKey = values.model === 'openai' ? process.env.OPENAI_API_KEY : undefined;
  const segments = await transcribe(chunks, { url, language: values.language, apiKey }, (done, total, start, text) =>
    log(`[${done}/${total}] ${start.toFixed(1)}s ${text}`),
  );

  const timeline = planTimeline(segments, duration, { offset: shotOffset, interval: shotInterval });
  const imageNames = timeline.map((_, index) => `${String(index + 1).padStart(3, '0')}.jpg`);
  timeline.forEach((entry, index) => {
    takeScreenshot(ffmpeg, video, entry.shotAt.toFixed(2), path.join(printsDir, imageNames[index]));
  });

  const meta = { videoName, duration, language: values.language };
  fs.writeFileSync(path.join(outDir, 'transcricao.md'), buildMarkdown(timeline, imageNames, meta));
  if (!values['no-html']) {
    const imagesBase64 = imageNames.map((name) => fs.readFileSync(path.join(printsDir, name)).toString('base64'));
    fs.writeFileSync(path.join(outDir, 'transcricao.html'), buildHtml(timeline, imagesBase64, meta));
  }
  fs.writeFileSync(path.join(outDir, 'segments.json'), JSON.stringify(segments, null, 2));

  console.log(
    JSON.stringify({
      outDir,
      html: values['no-html'] ? null : path.join(outDir, 'transcricao.html'),
      markdown: path.join(outDir, 'transcricao.md'),
      segments: segments.length,
      screenshots: timeline.length,
      estimateTokens: estimateTokens(segments, timeline.length, duration),
    }),
  );
} finally {
  shutdown();
  fs.rmSync(workDir, { recursive: true, force: true });
}
