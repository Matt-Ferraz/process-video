const LABELS = {
  pt: { heading: 'Transcrição', video: 'Vídeo', note: 'Cada print foi tirado após o início do trecho.' },
  en: { heading: 'Transcript', video: 'Video', note: 'Each screenshot was taken after the start of the segment.' },
};

export function clock(seconds) {
  const total = Math.floor(seconds);
  const part = (value) => String(value).padStart(2, '0');
  return `${part(Math.floor(total / 3600))}:${part(Math.floor((total % 3600) / 60))}:${part(total % 60)}`;
}

export function buildMarkdown(segments, imageNames, { videoName, duration, language }) {
  const labels = LABELS[language] ?? LABELS.en;
  return [
    `# ${labels.heading}: ${videoName}`,
    '',
    `${labels.video}: \`${videoName}\` (${clock(duration)}). ${labels.note}`,
    '',
    ...segments.flatMap((segment, index) => [
      `## [${clock(segment.startSeconds)}]`,
      '',
      `![${clock(segment.startSeconds)}](prints/${imageNames[index]})`,
      '',
      ...(segment.text ? [segment.text, ''] : []),
    ]),
  ].join('\n');
}
