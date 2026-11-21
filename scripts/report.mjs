const LABELS = {
  pt: { heading: 'Transcrição', video: 'Vídeo', audio: 'Áudio', note: 'Cada print foi tirado após o início do trecho.' },
  en: { heading: 'Transcript', video: 'Video', audio: 'Audio', note: 'Each screenshot was taken after the start of the segment.' },
};

function sourceLine(labels, videoName, duration, audioOnly) {
  if (audioOnly) return `${labels.audio}: \`${videoName}\` (${clock(duration)}).`;
  return `${labels.video}: \`${videoName}\` (${clock(duration)}). ${labels.note}`;
}

export function clock(seconds) {
  const total = Math.floor(seconds);
  const part = (value) => String(value).padStart(2, '0');
  return `${part(Math.floor(total / 3600))}:${part(Math.floor((total % 3600) / 60))}:${part(total % 60)}`;
}

export function buildMarkdown(segments, imageNames, { videoName, duration, language }) {
  const labels = LABELS[language] ?? LABELS.en;
  const audioOnly = !imageNames;
  return [
    `# ${labels.heading}: ${videoName}`,
    '',
    sourceLine(labels, videoName, duration, audioOnly),
    '',
    ...segments.flatMap((segment, index) => [
      `## [${clock(segment.startSeconds)}]`,
      '',
      ...(audioOnly ? [] : [`![${clock(segment.startSeconds)}](prints/${imageNames[index]})`, '']),
      ...(segment.text ? [segment.text, ''] : []),
    ]),
  ].join('\n');
}
