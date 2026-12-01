import { toWav } from './segment.mjs';

const PORTUGUESE_PROMPT =
  'Transcrição literal de uma aula universitária em português do Brasil, com pontuação correta.';
const CONTEXT_TAIL = 200;
const REQUEST_TIMEOUT_MS = 300000;

export const LOCAL_URL = 'http://127.0.0.1:8178/v1/audio/transcriptions';
export const OPENAI_URL = 'https://api.openai.com/v1/audio/transcriptions';

export function buildPrompt(previous, language) {
  const base = language === 'pt' ? PORTUGUESE_PROMPT : '';
  return `${base} ${previous.slice(-CONTEXT_TAIL)}`.trim();
}

async function transcribeChunk(chunk, previous, { url, language, apiKey }) {
  const form = new FormData();
  form.append('file', new Blob([toWav(chunk.samples)], { type: 'audio/wav' }), 'chunk.wav');
  form.append('model', 'whisper-1');
  form.append('language', language);
  form.append('response_format', 'json');
  form.append('prompt', buildPrompt(previous, language));
  if (!apiKey) form.append('suppress_nst', 'true');
  const response = await fetch(url, {
    method: 'POST',
    body: form,
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`transcription failed: HTTP ${response.status}`);
  const body = await response.json();
  return String(body.text ?? '').replace(/\s+/gu, ' ').trim();
}

export async function transcribe(chunks, options, onProgress = () => {}) {
  const results = [];
  let previous = '';
  for (const chunk of chunks) {
    const text = await transcribeChunk(chunk, previous, options);
    previous = text;
    results.push({ startSeconds: chunk.startSeconds, endSeconds: chunk.endSeconds, text });
    onProgress(results.length, chunks.length, chunk.startSeconds, text);
  }
  return results;
}
