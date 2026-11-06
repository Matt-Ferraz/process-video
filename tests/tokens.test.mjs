import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateTokens } from '../scripts/tokens.mjs';

test('counts text per segment and images per screenshot, normalized per minute', () => {
  const segments = [{ text: 'a'.repeat(400) }, { text: 'b'.repeat(400) }];
  const estimate = estimateTokens(segments, 12, 120);
  assert.equal(estimate.textTokens, 2 * (100 + 12));
  assert.equal(estimate.imageTokens, 12 * 1229);
  assert.equal(estimate.textPerMinute, 112);
  assert.equal(estimate.imagesPerMinute, 7374);
});

test('handles a video with no speech', () => {
  const estimate = estimateTokens([], 0, 0);
  assert.deepEqual([estimate.textTokens, estimate.imageTokens], [0, 0]);
});
