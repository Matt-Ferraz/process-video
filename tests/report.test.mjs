import assert from 'node:assert/strict';
import { test } from 'node:test';
import { containerPath, hasVideoStream } from '../scripts/media.mjs';
import { buildMarkdown, clock } from '../scripts/report.mjs';

const segments = [
  { startSeconds: 0, endSeconds: 8, text: 'olá <b>mundo</b>' },
  { startSeconds: 3725, endSeconds: 3740, text: 'fim' },
];
const meta = { videoName: 'aula.mp4', duration: 3740, language: 'pt' };

test('clock formats hours, minutes and seconds', () => {
  assert.equal(clock(3725.9), '01:02:05');
});

test('markdown links screenshots by relative path', () => {
  const markdown = buildMarkdown(segments, ['001.jpg', '002.jpg'], meta);
  assert.match(markdown, /## \[01:02:05\]/u);
  assert.match(markdown, /!\[00:00:00\]\(prints\/001\.jpg\)/u);
});

test('markdown keeps segment text and no html report is built', () => {
  const markdown = buildMarkdown(segments, ['001.jpg', '002.jpg'], meta);
  assert.match(markdown, /olá <b>mundo<\/b>/u);
  assert.doesNotMatch(markdown, /base64/u);
});

test('audio only markdown has timestamps and text but no screenshots', () => {
  const markdown = buildMarkdown(segments, null, { ...meta, videoName: 'voz.m4a' });
  assert.match(markdown, /Áudio: `voz\.m4a` \(01:02:20\)\.\n/u);
  assert.match(markdown, /## \[01:02:05\]\n\nfim/u);
  assert.doesNotMatch(markdown, /prints\//u);
  assert.doesNotMatch(markdown, /print foi tirado/u);
});

function fakeFfmpeg(failure) {
  return {
    translate: (file) => file,
    run: () => {
      if (failure) throw new Error(failure);
    },
  };
}

test('hasVideoStream is false only when ffmpeg finds no video stream', () => {
  assert.equal(hasVideoStream(fakeFfmpeg(null), 'aula.mp4'), true);
  assert.equal(hasVideoStream(fakeFfmpeg("ffmpeg failed: Stream map '0:V:0' matches no streams."), 'voz.m4a'), false);
  assert.throws(() => hasVideoStream(fakeFfmpeg('ffmpeg failed: No such file'), 'x.mp4'), /No such file/u);
});

test('containerPath maps host files into mounts', () => {
  const mounts = [
    { host: '/videos', container: '/in' },
    { host: '/videos/out', container: '/out' },
  ];
  assert.equal(containerPath(mounts, '/videos/aula.mp4'), '/in/aula.mp4');
  assert.equal(containerPath(mounts, '/videos/out/prints/001.jpg'), '/out/prints/001.jpg');
  assert.throws(() => containerPath(mounts, '/other/file'), /outside/u);
});

test('a video with no screenshots keeps the video label without the screenshot note', () => {
  const markdown = buildMarkdown(segments, null, { ...meta, hasVideo: true });
  assert.match(markdown, /Vídeo: `aula\.mp4` \(01:02:20\)\.\n/u);
  assert.doesNotMatch(markdown, /print foi tirado/u);
});
