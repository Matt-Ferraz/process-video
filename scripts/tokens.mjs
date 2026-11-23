import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CHARS_PER_TOKEN = 4;
export const TEXT_TOKENS_PER_MINUTE = 600;
export const TOOL_OVERHEAD_TOKENS = 600;
export const SHOT_LONG_EDGE = 1280;
const PATCH = 28;
const CONTEXT_SHARE_FOR_VIDEO = 0.5;
const LARGE_CONTEXT = 200000;
const IMAGE_LIMIT_SMALL_CONTEXT = 100;
const IMAGE_LIMIT_LARGE_CONTEXT = 600;
const MIN_SECONDS_PER_SHOT = 1;
const SKILL_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'process-video', 'SKILL.md');

export function textTokens(text) {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function skillTokens() {
  return fs.existsSync(SKILL_FILE) ? textTokens(fs.readFileSync(SKILL_FILE, 'utf8')) : 0;
}

export function imageTokens(width, height) {
  return Math.ceil(width / PATCH) * Math.ceil(height / PATCH);
}

export function shotSize(width, height) {
  const scale = Math.min(1, SHOT_LONG_EDGE / Math.max(width, height));
  const even = (value) => Math.max(2, Math.round((value * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

export function imageLimit(contextWindow) {
  return contextWindow > LARGE_CONTEXT ? IMAGE_LIMIT_LARGE_CONTEXT : IMAGE_LIMIT_SMALL_CONTEXT;
}

export function planBudget({ durationSeconds, hasVideo, width, height, ceiling, contextWindow, imagesInConversation, skillTokens }) {
  const minutes = durationSeconds / 60;
  const transcriptTokens = Math.ceil(minutes * TEXT_TOKENS_PER_MINUTE);
  const overheadTokens = skillTokens + TOOL_OVERHEAD_TOKENS;
  const shot = hasVideo ? shotSize(width, height) : null;
  const perShotTokens = shot ? imageTokens(shot.width, shot.height) : 0;
  let recommendedShots = 0;
  if (shot) {
    const imageBudget = contextWindow * CONTEXT_SHARE_FOR_VIDEO - transcriptTokens - overheadTokens;
    const byTokens = Math.floor(Math.max(0, imageBudget) / perShotTokens);
    const byImages = Math.max(0, imageLimit(contextWindow) - imagesInConversation);
    const byDensity = Math.max(1, Math.ceil(durationSeconds / MIN_SECONDS_PER_SHOT));
    recommendedShots = Math.max(0, Math.min(ceiling, byTokens, byImages, byDensity));
  }
  const screenshotTokens = recommendedShots * perShotTokens;
  return {
    recommendedShots,
    secondsBetweenShots: recommendedShots > 0 ? Math.round((durationSeconds / recommendedShots) * 10) / 10 : null,
    shotWidth: shot ? shot.width : null,
    shotHeight: shot ? shot.height : null,
    perShotTokens,
    transcriptTokens,
    screenshotTokens,
    overheadTokens,
    totalTokens: transcriptTokens + screenshotTokens + overheadTokens,
    budgetTokens: Math.floor(contextWindow * CONTEXT_SHARE_FOR_VIDEO),
  };
}

export function measuredTokens({ markdown, shotSizes, durationSeconds, skillTokens }) {
  const transcriptTokens = textTokens(markdown);
  const screenshotTokens = shotSizes.reduce((total, size) => total + imageTokens(size.width, size.height), 0);
  const overheadTokens = skillTokens + TOOL_OVERHEAD_TOKENS;
  const totalTokens = transcriptTokens + screenshotTokens + overheadTokens;
  const minutes = Math.max(durationSeconds / 60, 1 / 60);
  return {
    transcriptTokens,
    screenshotTokens,
    screenshots: shotSizes.length,
    overheadTokens,
    totalTokens,
    transcriptPerMinute: Math.round(transcriptTokens / minutes),
    totalPerMinute: Math.round(totalTokens / minutes),
  };
}
