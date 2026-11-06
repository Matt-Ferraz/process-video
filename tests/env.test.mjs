import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choosePlan, modelDir, setModelDir, setModelDirFromArgs } from '../scripts/env.mjs';

const base = {
  platform: 'win32',
  serverUp: false,
  ffmpeg: false,
  whisperServer: false,
  docker: { installed: true, running: true, imagePresent: true },
  modelPresent: true,
  openaiKey: false,
};

test('windows starts the docker backend and uses container ffmpeg', () => {
  const plan = choosePlan(base, 'local');
  assert.deepEqual([plan.backend, plan.ffmpeg, plan.problems], ['docker', 'docker', []]);
});

test('windows reports a stopped docker daemon', () => {
  const plan = choosePlan({ ...base, docker: { installed: true, running: false, imagePresent: false } }, 'local');
  assert.match(plan.problems[0], /daemon is not running/u);
});

test('windows never pulls the image on its own', () => {
  const plan = choosePlan({ ...base, docker: { installed: true, running: true, imagePresent: false } }, 'local');
  assert.match(plan.problems[0], /docker pull/u);
});

test('an already running server is reused', () => {
  const plan = choosePlan({ ...base, serverUp: true, modelPresent: false }, 'local');
  assert.equal(plan.backend, 'existing');
  assert.deepEqual(plan.problems, []);
});

test('macos goes native with local ffmpeg', () => {
  const plan = choosePlan({ ...base, platform: 'darwin', ffmpeg: true, whisperServer: true }, 'local');
  assert.deepEqual([plan.backend, plan.ffmpeg, plan.problems], ['native', 'path', []]);
});

test('macos lists every missing dependency', () => {
  const plan = choosePlan({ ...base, platform: 'darwin', modelPresent: false }, 'local');
  assert.equal(plan.problems.length, 3);
});

test('openai mode needs the key and skips the local backend', () => {
  assert.match(choosePlan(base, 'openai').problems[0], /OPENAI_API_KEY/u);
  const plan = choosePlan({ ...base, openaiKey: true }, 'openai');
  assert.deepEqual([plan.backend, plan.problems], ['none', []]);
});

test('model dir from the plugin option overrides the environment', () => {
  const previous = process.env.PROCESS_VIDEO_MODEL_DIR;
  process.env.PROCESS_VIDEO_MODEL_DIR = '/from/env';
  setModelDirFromArgs(['video.mp4', '--model-dir', ' /from/plugin ']);
  assert.equal(modelDir(), '/from/plugin');
  process.env.PROCESS_VIDEO_MODEL_DIR = previous ?? '';
  if (previous === undefined) delete process.env.PROCESS_VIDEO_MODEL_DIR;
});

test('an empty or unsubstituted plugin option keeps the environment value', () => {
  const previous = process.env.PROCESS_VIDEO_MODEL_DIR;
  process.env.PROCESS_VIDEO_MODEL_DIR = '/from/env';
  setModelDir('');
  setModelDir('${user_config.model_dir}');
  setModelDir(undefined);
  assert.equal(modelDir(), '/from/env');
  process.env.PROCESS_VIDEO_MODEL_DIR = previous ?? '';
  if (previous === undefined) delete process.env.PROCESS_VIDEO_MODEL_DIR;
});
