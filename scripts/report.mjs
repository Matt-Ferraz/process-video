const LABELS = {
  pt: {
    heading: 'Transcrição',
    video: 'Vídeo',
    audio: 'Áudio',
    note: 'Cada print foi tirado após o início do trecho.',
    locale: 'pt-BR',
    tokens: (t) =>
      `Tokens estimados para o Claude digerir este relatório: ~${t.total} (transcrição ${t.transcript}, ${t.screenshots} prints ${t.images}, skill e ferramentas ${t.overhead}), cerca de ${t.perMinute} por minuto de vídeo.`,
  },
  en: {
    heading: 'Transcript',
    video: 'Video',
    audio: 'Audio',
    note: 'Each screenshot was taken after the start of the segment.',
    locale: 'en-US',
    tokens: (t) =>
      `Estimated tokens for Claude to digest this report: ~${t.total} (transcript ${t.transcript}, ${t.screenshots} screenshots ${t.images}, skill and tools ${t.overhead}), about ${t.perMinute} per video minute.`,
  },
};

function tokenLine(labels, tokens) {
  const format = (value) => value.toLocaleString(labels.locale);
  return labels.tokens({
    total: format(tokens.totalTokens),
    transcript: format(tokens.transcriptTokens),
    screenshots: tokens.screenshots,
    images: format(tokens.screenshotTokens),
    overhead: format(tokens.overheadTokens),
    perMinute: format(tokens.totalPerMinute),
  });
}

function sourceLine(labels, videoName, duration, audioOnly, hasVideo) {
  const kind = hasVideo ? labels.video : labels.audio;
  const note = audioOnly ? '' : ` ${labels.note}`;
  return `${kind}: \`${videoName}\` (${clock(duration)}).${note}`;
}

export function clock(seconds) {
  const total = Math.floor(seconds);
  const part = (value) => String(value).padStart(2, '0');
  return `${part(Math.floor(total / 3600))}:${part(Math.floor((total % 3600) / 60))}:${part(total % 60)}`;
}

export function buildMarkdown(segments, imageNames, { videoName, duration, language, tokens, hasVideo }) {
  const labels = LABELS[language] ?? LABELS.en;
  const audioOnly = !imageNames;
  return [
    `# ${labels.heading}: ${videoName}`,
    '',
    sourceLine(labels, videoName, duration, audioOnly, hasVideo ?? !audioOnly),
    '',
    ...(tokens ? [tokenLine(labels, tokens), ''] : []),
    ...segments.flatMap((segment, index) => [
      `## [${clock(segment.startSeconds)}]`,
      '',
      ...(audioOnly ? [] : [`![${clock(segment.startSeconds)}](prints/${imageNames[index]})`, '']),
      ...(segment.text ? [segment.text, ''] : []),
    ]),
  ].join('\n');
}
