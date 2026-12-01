import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DOCKER_IMAGE, HEALTH_URL, MODEL_FILE, PORT, modelDir } from './env.mjs';

const CONTAINER = 'process-video-whisper';
const STATE_FILE = path.join(os.tmpdir(), 'process-video-backend.json');
const HEALTH_TIMEOUT_MS = 180000;
const SERVER_ARGS = ['--port', String(PORT), '-l', 'pt', '--inference-path', '/v1/audio/transcriptions'];
const quietEnv = { ...process.env, MSYS_NO_PATHCONV: '1' };

async function waitHealthy(isAlive) {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!isAlive()) throw new Error('whisper-server exited before becoming healthy');
    try {
      const response = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('whisper-server did not become healthy in time');
}

function saveState(handle) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(handle));
}

async function startDocker({ videoDir, outDir }) {
  spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
  const run = spawnSync(
    'docker',
    [
      'run', '--rm', '-d', '--name', CONTAINER, '--gpus', 'all',
      '-p', `127.0.0.1:${PORT}:${PORT}`,
      '-v', `${modelDir()}:/models:ro`,
      '-v', `${videoDir}:/in:ro`,
      '-v', `${outDir}:/out`,
      DOCKER_IMAGE,
      `whisper-server -m /models/${MODEL_FILE} --host 0.0.0.0 ${SERVER_ARGS.join(' ')}`,
    ],
    { encoding: 'utf8', env: quietEnv },
  );
  if (run.status !== 0) throw new Error(`docker run failed: ${run.stderr.trim()}`);
  const handle = { kind: 'docker', containerId: run.stdout.trim() };
  saveState(handle);
  try {
    await waitHealthy(
      () => spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', CONTAINER], { encoding: 'utf8' }).stdout.trim() === 'true',
    );
  } catch (error) {
    stopBackend(handle);
    throw error;
  }
  return handle;
}

async function startNative() {
  const child = spawn(
    'whisper-server',
    ['-m', path.join(modelDir(), MODEL_FILE), '--host', '127.0.0.1', ...SERVER_ARGS],
    { stdio: 'ignore' },
  );
  const handle = { kind: 'native', pid: child.pid };
  saveState(handle);
  let exited = false;
  child.on('exit', () => {
    exited = true;
  });
  try {
    await waitHealthy(() => !exited);
  } catch (error) {
    stopBackend(handle);
    throw error;
  }
  return handle;
}

export async function startBackend(plan, paths) {
  if (plan.backend === 'docker') return startDocker(paths);
  if (plan.backend === 'native') return startNative();
  return { kind: 'none' };
}

export function stopBackend(handle) {
  if (!handle) return;
  if (handle.kind === 'docker') spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });
  if (handle.kind === 'native') {
    try {
      process.kill(handle.pid);
    } catch {}
  }
  if (handle.kind === 'docker' || handle.kind === 'native') fs.rmSync(STATE_FILE, { force: true });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'stop') {
    const handle = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : null;
    stopBackend(handle);
    console.log(handle ? `stopped ${handle.kind}` : 'nothing started by this skill');
  } else {
    console.error('usage: node backend.mjs stop');
    process.exit(1);
  }
}
