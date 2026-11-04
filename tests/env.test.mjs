import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choosePlan } from '../scripts/env.mjs';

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
