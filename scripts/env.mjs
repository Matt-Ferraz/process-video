import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const PORT = 8178;
export const HEALTH_URL = `http://127.0.0.1:${PORT}/health`;
export const MODEL_FILE = 'ggml-large-v3-q5_0.bin';
const INSTALL_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'install-model.mjs');
export const DOCKER_IMAGE =
  process.env.PROCESS_VIDEO_IMAGE ?? 'ghcr.io/ggml-org/whisper.cpp:main-cuda';

export function modelDir() {
  return (
    process.env.PROCESS_VIDEO_MODEL_DIR ?? path.join(os.homedir(), '.cache', 'process-video', 'models')
  );
}

export function setModelDir(value) {
  if (typeof value !== 'string') return;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.startsWith('${')) return;
  process.env.PROCESS_VIDEO_MODEL_DIR = trimmed;
}

export function setModelDirFromArgs(args) {
  const { values } = parseArgs({ args, options: { 'model-dir': { type: 'string' } }, strict: false });
  setModelDir(values['model-dir']);
}

function succeeds(command, args) {
  return spawnSync(command, args, { stdio: 'ignore' }).status === 0;
}

async function serverResponds() {
  try {
    const response = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

export async function detect() {
  const dockerInstalled = succeeds('docker', ['--version']);
  const dockerRunning = dockerInstalled && succeeds('docker', ['info']);
  return {
    platform: process.platform,
    serverUp: await serverResponds(),
    ffmpeg: succeeds('ffmpeg', ['-version']),
    whisperServer: succeeds('whisper-server', ['--help']),
    docker: {
      installed: dockerInstalled,
      running: dockerRunning,
      imagePresent: dockerRunning && succeeds('docker', ['image', 'inspect', DOCKER_IMAGE]),
    },
    modelPresent: fs.existsSync(path.join(modelDir(), MODEL_FILE)),
    openaiKey: Boolean(process.env.OPENAI_API_KEY),
  };
}

export function choosePlan(env, model) {
  const problems = [];
  const useDockerFfmpeg = env.platform !== 'darwin';
  let backend = 'none';

  if (useDockerFfmpeg) {
    if (!env.docker.installed) problems.push('Docker is not installed.');
    else if (!env.docker.running) problems.push('Docker is installed but the daemon is not running. Start Docker Desktop.');
    else if (!env.docker.imagePresent)
      problems.push(`Docker image missing. Run: docker pull ${DOCKER_IMAGE} (about 2.3 GB compressed).`);
  } else if (!env.ffmpeg) {
    problems.push('ffmpeg not found. Run: brew install ffmpeg');
  }

  if (model === 'openai') {
    if (!env.openaiKey) problems.push('OPENAI_API_KEY is not set in the environment.');
  } else if (env.serverUp) {
    backend = 'existing';
  } else {
    backend = useDockerFfmpeg ? 'docker' : 'native';
    if (backend === 'native' && !env.whisperServer)
      problems.push('whisper-server not found. Run: brew install whisper-cpp');
    if (!env.modelPresent)
      problems.push(
        `Model missing in ${modelDir()}. Run: node "${INSTALL_SCRIPT}" --model-dir "${modelDir()}" (about 1.1 GB), or point model_dir at the folder that already has ${MODEL_FILE}.`,
      );
  }

  return { backend, ffmpeg: useDockerFfmpeg ? 'docker' : 'path', problems };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  setModelDirFromArgs(process.argv.slice(2));
  const env = await detect();
  console.log(JSON.stringify({ env, plan: choosePlan(env, 'local') }, null, 2));
}
