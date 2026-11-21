import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DOCKER_IMAGE } from './env.mjs';

const FFMPEG_FLAGS = ['-hide_banner', '-loglevel', 'error', '-y'];
const quietEnv = { ...process.env, MSYS_NO_PATHCONV: '1' };

function inside(directory, file) {
  const relative = path.relative(directory, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export function containerPath(mounts, file) {
  const mount = [...mounts]
    .sort((a, b) => b.host.length - a.host.length)
    .find(({ host }) => inside(host, file));
  if (!mount) throw new Error(`path outside mounted directories: ${file}`);
  return `${mount.container}/${path.relative(mount.host, file).split(path.sep).join('/')}`;
}

export function createFfmpeg({ mode, mounts, containerId }) {
  const translate = (file) => (mode === 'docker' ? containerPath(mounts, file) : file);
  const run = (args) => {
    const flags = [...FFMPEG_FLAGS, ...args];
    let command = 'ffmpeg';
    let argv = flags;
    if (mode === 'docker' && containerId) {
      command = 'docker';
      argv = ['exec', containerId, 'ffmpeg', ...flags];
    } else if (mode === 'docker') {
      command = 'docker';
      argv = [
        'run', '--rm',
        ...mounts.flatMap(({ host, container, readOnly }) => ['-v', `${host}:${container}${readOnly ? ':ro' : ''}`]),
        '--entrypoint', 'ffmpeg', DOCKER_IMAGE, ...flags,
      ];
    }
    const result = spawnSync(command, argv, { encoding: 'utf8', env: quietEnv });
    if (result.status !== 0) throw new Error(`ffmpeg failed: ${(result.stderr || result.error?.message || '').trim()}`);
  };
  return { run, translate };
}

export function extractAudio(ffmpeg, video, pcmFile) {
  ffmpeg.run(['-i', ffmpeg.translate(video), '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', ffmpeg.translate(pcmFile)]);
  const buffer = fs.readFileSync(pcmFile);
  const even = buffer.length - (buffer.length % 2);
  return new Int16Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + even));
}

export function hasVideoStream(ffmpeg, video) {
  try {
    ffmpeg.run(['-i', ffmpeg.translate(video), '-map', '0:V:0', '-frames:v', '1', '-f', 'null', '-']);
    return true;
  } catch (error) {
    if (/matches no streams/u.test(error.message)) return false;
    throw error;
  }
}

export function takeScreenshot(ffmpeg, video, seconds, imageFile) {
  ffmpeg.run([
    '-ss', String(seconds), '-i', ffmpeg.translate(video),
    '-frames:v', '1', '-vf', 'scale=1280:-2', '-q:v', '3', ffmpeg.translate(imageFile),
  ]);
}
