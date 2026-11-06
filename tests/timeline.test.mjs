import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildHtml, buildMarkdown } from '../scripts/report.mjs';
import { planTimeline } from '../scripts/timeline.mjs';

const spoken = [
  { startSeconds: 0, endSeconds: 8, text: 'primeiro' },
  { startSeconds: 20, endSeconds: 30, text: 'segundo' },
];

test('interval 0 keeps only the spoken segments', () => {
  const timeline = planTimeline(spoken, 40, { offset: 1, interval: 0 });
  assert.deepEqual(timeline.map((entry) => entry.text), ['primeiro', 'segundo']);
});

test('adds silent screenshots between segments, ordered by time', () => {
  const timeline = planTimeline(spoken, 40, { offset: 1, interval: 5 });
  assert.deepEqual(timeline.map((entry) => entry.startSeconds), [0, 5, 10, 15, 20, 25, 30, 35]);
  assert.deepEqual(
    timeline.filter((entry) => entry.text).map((entry) => entry.text),
    ['primeiro', 'segundo'],
  );
});

test('skips a periodic shot that would duplicate a segment shot', () => {
  const timeline = planTimeline(spoken, 40, { offset: 1, interval: 5 });
  assert.equal(timeline.filter((entry) => entry.startSeconds === 0).length, 1);
  assert.equal(timeline.filter((entry) => entry.startSeconds === 20).length, 1);
});

test('shots never go past the end of the video', () => {
  const timeline = planTimeline(spoken, 22, { offset: 5, interval: 5 });
  assert.ok(timeline.every((entry) => entry.shotAt <= 21.9));
});

test('report renders image-only entries without a text paragraph', () => {
  const entries = [{ startSeconds: 5, endSeconds: 5, text: '' }];
  const meta = { videoName: 'tela.mp4', duration: 10, language: 'pt' };
  const markdown = buildMarkdown(entries, ['001.jpg'], meta);
  const html = buildHtml(entries, ['AAA'], meta);
  assert.match(markdown, /!\[00:00:05\]\(prints\/001\.jpg\)/u);
  assert.doesNotMatch(html, /<p><\/p>/u);
  assert.match(html, /<section><h2>\[00:00:05\]<\/h2><img [^>]+><\/section>/u);
});
