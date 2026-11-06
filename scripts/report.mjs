const LABELS = {
  pt: { heading: 'Transcrição', video: 'Vídeo', note: 'Cada print foi tirado após o início do trecho.', lang: 'pt-BR' },
  en: { heading: 'Transcript', video: 'Video', note: 'Each screenshot was taken after the start of the segment.', lang: 'en' },
};

const STYLE = `:root{--bg:#fff;--fg:#1c1c1c;--muted:#555;--border:#ddd}
@media (prefers-color-scheme:dark){:root{--bg:#16181b;--fg:#e6e6e6;--muted:#9aa0a6;--border:#33373d}}
body{background:var(--bg);color:var(--fg);font-family:system-ui,sans-serif;max-width:900px;margin:0 auto;padding:24px 16px;line-height:1.55}
section{margin:0 0 32px}
h2{font-size:15px;margin:0 0 8px;color:var(--muted);font-variant-numeric:tabular-nums}
img{width:100%;height:auto;border:1px solid var(--border);border-radius:8px}
p{margin:10px 0 0;font-size:17px}`;

export function clock(seconds) {
  const total = Math.floor(seconds);
  const part = (value) => String(value).padStart(2, '0');
  return `${part(Math.floor(total / 3600))}:${part(Math.floor((total % 3600) / 60))}:${part(total % 60)}`;
}

export function escapeHtml(text) {
  return text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
}

const labelsFor = (language) => LABELS[language] ?? LABELS.en;

export function buildMarkdown(segments, imageNames, { videoName, duration, language }) {
  const labels = labelsFor(language);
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

export function buildHtml(segments, imagesBase64, { videoName, duration, language }) {
  const labels = labelsFor(language);
  const cards = segments
    .map(
      (segment, index) =>
        `<section><h2>[${clock(segment.startSeconds)}]</h2><img alt="${clock(segment.startSeconds)}" src="data:image/jpeg;base64,${imagesBase64[index]}">${segment.text ? `<p>${escapeHtml(segment.text)}</p>` : ''}</section>`,
    )
    .join('\n');
  const title = `${labels.heading}: ${escapeHtml(videoName)}`;
  return `<!doctype html><html lang="${labels.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${STYLE}</style></head><body><h1>${title}</h1><p>${labels.video}: ${clock(duration)}. ${labels.note}</p>${cards}</body></html>`;
}
