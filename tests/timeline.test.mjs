import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMarkdown } from '../scripts/report.mjs';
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

test('report renders image-only entries without a text line', () => {
  const entries = [{ startSeconds: 5, endSeconds: 5, text: '' }];
  const meta = { videoName: 'tela.mp4', duration: 10, language: 'pt' };
  const markdown = buildMarkdown(entries, ['001.jpg'], meta);
  assert.match(markdown, /## \[00:00:05\]\n\n!\[00:00:05\]\(prints\/001\.jpg\)\n$/u);
});

const longSpoken = Array.from({ length: 10 }, (_, index) => ({
  startSeconds: index * 30,
  endSeconds: index * 30 + 25,
  text: `trecho ${index}`,
}));

test('max shots caps the total and fills the budget with the smallest interval', () => {
  const timeline = planTimeline(longSpoken, 300, { offset: 1, maxShots: 40 });
  assert.ok(timeline.length <= 40);
  assert.ok(timeline.length >= 30);
  assert.equal(timeline.filter((entry) => entry.text).length, 10);
});

test('max shots keeps everything when the video is short enough', () => {
  const timeline = planTimeline(longSpoken, 300, { offset: 1, maxShots: 1000 });
  assert.ok(timeline.length > 250);
});

test('an explicit interval is a floor: the cap only widens it', () => {
  const timeline = planTimeline(longSpoken, 300, { offset: 1, interval: 5, maxShots: 40 });
  assert.ok(timeline.length <= 40);
  const silent = timeline.filter((entry) => !entry.text).map((entry) => entry.startSeconds);
  const gaps = silent.slice(1).map((time, index) => time - silent[index]);
  assert.ok(gaps.every((gap) => gap >= 5));
});

test('more speech segments than the cap are thinned evenly, first and last kept', () => {
  const timeline = planTimeline(longSpoken, 300, { offset: 1, maxShots: 4 });
  assert.equal(timeline.length, 4);
  assert.equal(timeline[0].text, 'trecho 0');
  assert.equal(timeline[3].text, 'trecho 9');
});

test('interval 0 with a cap takes no periodic shots', () => {
  const timeline = planTimeline(longSpoken, 300, { offset: 1, interval: 0, maxShots: 60 });
  assert.equal(timeline.length, 10);
});
