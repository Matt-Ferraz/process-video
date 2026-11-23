import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DOCKER_IMAGE } from './env.mjs';

const FFMPEG_FLAGS = ['-hide_banner', '-loglevel', 'error', '-y'];
const FFPROBE_FLAGS = ['-v', 'error', '-of', 'json'];
const SHOT_SCALE = 'scale=w=min(1280\\,iw):h=min(1280\\,ih):force_original_aspect_ratio=decrease:force_divisible_by=2';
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
  const execute = (tool, flags) => {
    let command = tool;
    let argv = flags;
    if (mode === 'docker' && containerId) {
      command = 'docker';
      argv = ['exec', containerId, tool, ...flags];
    } else if (mode === 'docker') {
      command = 'docker';
      argv = [
        'run', '--rm',
        ...mounts.flatMap(({ host, container, readOnly }) => ['-v', `${host}:${container}${readOnly ? ':ro' : ''}`]),
        '--entrypoint', tool, DOCKER_IMAGE, ...flags,
      ];
    }
    const result = spawnSync(command, argv, { encoding: 'utf8', env: quietEnv, maxBuffer: 16 * 1024 * 1024 });
    if (result.status !== 0) throw new Error(`${tool} failed: ${(result.stderr || result.error?.message || '').trim()}`);
    return result.stdout;
  };
  const run = (args) => {
    execute('ffmpeg', [...FFMPEG_FLAGS, ...args]);
  };
  const probe = (args) => JSON.parse(execute('ffprobe', [...FFPROBE_FLAGS, ...args]));
  return { run, probe, translate };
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
    '-frames:v', '1', '-vf', SHOT_SCALE, '-q:v', '3', ffmpeg.translate(imageFile),
  ]);
}

export function probeMedia(ffmpeg, file) {
  const info = ffmpeg.probe([
    '-show_entries', 'format=duration:stream=codec_type,width,height:stream_disposition=attached_pic',
    ffmpeg.translate(file),
  ]);
  const video = (info.streams ?? []).find(
    (stream) => stream.codec_type === 'video' && stream.disposition?.attached_pic !== 1,
  );
  return {
    durationSeconds: Number(info.format?.duration ?? 0),
    hasVideo: Boolean(video),
    width: video ? video.width : null,
    height: video ? video.height : null,
  };
}

export function jpegSize(buffer) {
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) };
    offset += 2 + buffer.readUInt16BE(offset + 2);
  }
  throw new Error('not a JPEG with a frame header');
}
