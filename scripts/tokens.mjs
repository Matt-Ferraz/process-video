const CHARS_PER_TOKEN = 4;
const TOKENS_PER_SEGMENT_LINE = 12;
const TOKENS_PER_SCREENSHOT = Math.ceil((1280 * 720) / 750);

export function estimateTokens(segments, screenshots, durationSeconds) {
  const minutes = Math.max(durationSeconds / 60, 1 / 60);
  const textTokens = segments.reduce(
    (total, segment) => total + Math.ceil(segment.text.length / CHARS_PER_TOKEN) + TOKENS_PER_SEGMENT_LINE,
    0,
  );
  const imageTokens = screenshots * TOKENS_PER_SCREENSHOT;
  return {
    textTokens,
    imageTokens,
    textPerMinute: Math.round(textTokens / minutes),
    imagesPerMinute: Math.round(imageTokens / minutes),
  };
}
