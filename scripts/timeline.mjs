function clampShot(seconds, duration) {
  return Math.min(seconds, Math.max(0, duration - 0.1));
}

export function planTimeline(segments, duration, { offset, interval }) {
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
