import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { choosePlan, detect, setModelDir } from './env.mjs';
import { createFfmpeg, probeMedia } from './media.mjs';
import { planBudget, skillTokens } from './tokens.mjs';

const DEFAULT_CEILING = 100;
const DEFAULT_CONTEXT_WINDOW = 200000;

function positiveInteger(value, fallback) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  const parsed = trimmed === '' ? Number.NaN : Number(trimmed);
  return parsed >= 0 ? Math.floor(parsed) : fallback;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    model: { type: 'string', default: 'local' },
    'model-dir': { type: 'string' },
    ceiling: { type: 'string' },
    'context-window': { type: 'string' },
    'images-in-conversation': { type: 'string' },
  },
});
setModelDir(values['model-dir']);

const file = positionals[0] ? path.resolve(positionals[0]) : null;
if (!file || !fs.existsSync(file)) {
  process.stderr.write(
    'usage: node probe.mjs <file> [--model-dir dir] [--ceiling 100] [--context-window 200000] [--images-in-conversation 0]\n',
  );
  process.exit(1);
}

const env = await detect();
const plan = choosePlan(env, values.model);
const ffmpegMissing = plan.problems.some((problem) => /ffmpeg|Docker/u.test(problem));
let media = null;
let estimate = null;
if (!ffmpegMissing) {
  const ffmpeg = createFfmpeg({
    mode: plan.ffmpeg,
    mounts: [{ host: path.dirname(file), container: '/in', readOnly: true }],
  });
  media = { file, sizeBytes: fs.statSync(file).size, ...probeMedia(ffmpeg, file) };
  estimate = planBudget({
    durationSeconds: media.durationSeconds,
    hasVideo: media.hasVideo,
    width: media.width,
    height: media.height,
    ceiling: positiveInteger(values.ceiling, DEFAULT_CEILING),
    contextWindow: positiveInteger(values['context-window'], DEFAULT_CONTEXT_WINDOW) || DEFAULT_CONTEXT_WINDOW,
    imagesInConversation: positiveInteger(values['images-in-conversation'], 0),
    skillTokens: skillTokens(),
  });
}

console.log(JSON.stringify({ plan, media, estimate }, null, 2));
