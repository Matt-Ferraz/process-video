import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jpegSize } from '../scripts/media.mjs';
import { buildMarkdown } from '../scripts/report.mjs';
import { imageTokens, measuredTokens, planBudget, shotSize, skillTokens } from '../scripts/tokens.mjs';

const landscape = {
  durationSeconds: 132,
  hasVideo: true,
  width: 1920,
  height: 1080,
  ceiling: 100,
  contextWindow: 200000,
  imagesInConversation: 0,
  skillTokens: 2000,
};

test('image tokens follow the 28 px patch rule', () => {
  assert.equal(imageTokens(1280, 720), 1196);
  assert.equal(imageTokens(720, 1280), 1196);
  assert.equal(imageTokens(28, 28), 1);
});

test('screenshots keep the long edge at 1280 without upscaling', () => {
  assert.deepEqual(shotSize(1920, 1080), { width: 1280, height: 720 });
  assert.deepEqual(shotSize(1080, 1920), { width: 720, height: 1280 });
  assert.deepEqual(shotSize(3420, 2224), { width: 1280, height: 832 });
  assert.deepEqual(shotSize(640, 360), { width: 640, height: 360 });
});

test('a short video gets as many shots as the ceiling and the budget allow', () => {
  const plan = planBudget(landscape);
  assert.equal(plan.perShotTokens, 1196);
  assert.equal(plan.recommendedShots, 80);
  assert.ok(plan.totalTokens <= plan.budgetTokens);
});

test('the ceiling and the images already in the conversation bound the recommendation', () => {
  assert.equal(planBudget({ ...landscape, ceiling: 30 }).recommendedShots, 30);
  assert.equal(planBudget({ ...landscape, imagesInConversation: 90 }).recommendedShots, 10);
});

test('a large context window allows more shots', () => {
  const plan = planBudget({ ...landscape, durationSeconds: 3600, ceiling: 600, contextWindow: 1000000 });
  assert.ok(plan.recommendedShots > 300);
  assert.ok(plan.totalTokens <= plan.budgetTokens);
});

test('a very short clip never gets more than one shot per second', () => {
  assert.equal(planBudget({ ...landscape, durationSeconds: 12 }).recommendedShots, 12);
});

test('audio has no shots and costs only the transcript', () => {
  const plan = planBudget({ ...landscape, hasVideo: false, width: null, height: null });
  assert.deepEqual([plan.recommendedShots, plan.screenshotTokens, plan.secondsBetweenShots], [0, 0, null]);
});

test('measured tokens add transcript, real screenshot sizes and overhead', () => {
  const tokens = measuredTokens({
    markdown: 'a'.repeat(4000),
    shotSizes: [
      { width: 1280, height: 720 },
      { width: 720, height: 1280 },
    ],
    durationSeconds: 120,
    skillTokens: 2000,
  });
  assert.deepEqual(
    [tokens.transcriptTokens, tokens.screenshotTokens, tokens.screenshots, tokens.overheadTokens],
    [1000, 2392, 2, 2600],
  );
  assert.equal(tokens.totalTokens, 5992);
  assert.equal(tokens.totalPerMinute, 2996);
});

test('the skill text is counted from SKILL.md', () => {
  assert.ok(skillTokens() > 500);
});

test('jpegSize reads width and height from the frame header', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0xd0, 0x05, 0x00, 0x03]);
  assert.deepEqual(jpegSize(Buffer.concat([jpeg, Buffer.alloc(16)])), { width: 1280, height: 720 });
  assert.throws(() => jpegSize(Buffer.from([0xff, 0xd8, 0x00])), /not a JPEG/u);
});

test('the report header states the token estimate', () => {
  const tokens = measuredTokens({ markdown: 'a'.repeat(4000), shotSizes: [], durationSeconds: 60, skillTokens: 0 });
  const markdown = buildMarkdown([{ startSeconds: 0, endSeconds: 5, text: 'oi' }], null, {
    videoName: 'voz.m4a',
    duration: 60,
    language: 'pt',
    tokens,
  });
  assert.match(markdown, /Tokens estimados para o Claude digerir este relatório: ~1\.600/u);
});
