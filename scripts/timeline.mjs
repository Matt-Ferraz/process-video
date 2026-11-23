const STEP = 0.1;
const AUTO_FLOOR = 1;
const DEFAULT_FIXED_INTERVAL = 5;

function clampShot(seconds, duration) {
  return Math.min(seconds, Math.max(0, duration - 0.1));
}

function buildTimeline(segments, duration, offset, interval) {
  const spoken = segments.map((segment) => ({
    startSeconds: segment.startSeconds,
    endSeconds: segment.endSeconds,
    text: segment.text,
    shotAt: clampShot(segment.startSeconds + offset, duration),
  }));
  const periodic = [];
  if (interval > 0) {
    for (let at = 0; at < duration; at += interval) {
      if (spoken.every((entry) => Math.abs(entry.shotAt - at) >= interval / 2)) {
        periodic.push({ startSeconds: at, endSeconds: at, text: '', shotAt: clampShot(at, duration) });
      }
    }
  }
  return [...spoken, ...periodic].sort((a, b) => a.startSeconds - b.startSeconds);
}

function thin(entries, count) {
  if (entries.length <= count) return entries;
  if (count === 1) return [entries[0]];
  return Array.from({ length: count }, (_, index) =>
    entries[Math.round((index * (entries.length - 1)) / (count - 1))],
  );
}

export function planTimeline(segments, duration, { offset, interval = null, maxShots = 0 }) {
  const cap = maxShots > 0 ? maxShots : Infinity;
  const floor = interval ?? (cap === Infinity ? DEFAULT_FIXED_INTERVAL : AUTO_FLOOR);
  if (floor === 0 || cap === Infinity) {
    return thin(buildTimeline(segments, duration, offset, floor), cap);
  }
  const intervalAt = (index) => floor + index * STEP;
  const fits = (index) => buildTimeline(segments, duration, offset, intervalAt(index)).length <= cap;
  const last = Math.max(0, Math.ceil((duration - floor) / STEP));
  if (!fits(last)) return thin(buildTimeline(segments, duration, offset, 0), cap);
  let low = 0;
  let high = last;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (fits(middle)) high = middle;
    else low = middle + 1;
  }
  return buildTimeline(segments, duration, offset, intervalAt(low));
}
