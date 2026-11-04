import assert from 'node:assert/strict';
import { test } from 'node:test';
import { containerPath } from '../scripts/media.mjs';
import { buildHtml, buildMarkdown, clock, escapeHtml } from '../scripts/report.mjs';

const segments = [
  { startSeconds: 0, endSeconds: 8, text: 'olá <b>mundo</b>' },
  { startSeconds: 3725, endSeconds: 3740, text: 'fim' },
];
const meta = { videoName: 'aula.mp4', duration: 3740, language: 'pt' };

test('clock formats hours, minutes and seconds', () => {
  assert.equal(clock(3725.9), '01:02:05');
});

test('escapeHtml escapes markup', () => {
  assert.equal(escapeHtml('<a>&'), '&lt;a&gt;&amp;');
});

test('markdown links screenshots by relative path', () => {
  const markdown = buildMarkdown(segments, ['001.jpg', '002.jpg'], meta);
  assert.match(markdown, /## \[01:02:05\]/u);
  assert.match(markdown, /!\[00:00:00\]\(prints\/001\.jpg\)/u);
});

test('html is self contained, escaped and supports dark mode', () => {
  const html = buildHtml(segments, ['AAA', 'BBB'], meta);
  assert.match(html, /src="data:image\/jpeg;base64,AAA"/u);
  assert.match(html, /olá &lt;b&gt;mundo&lt;\/b&gt;/u);
  assert.match(html, /prefers-color-scheme:dark/u);
  assert.doesNotMatch(html, /src="prints\//u);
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
