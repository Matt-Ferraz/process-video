import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { buildPrompt, transcribe } from '../scripts/transcribe.mjs';

function chunk(startSeconds) {
  return { startSeconds, endSeconds: startSeconds + 1, samples: new Int16Array(16) };
}

async function withServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}/v1/audio/transcriptions`);
  } finally {
    server.close();
  }
}

test('buildPrompt appends only the last 200 characters of the previous text', () => {
  const prompt = buildPrompt('x'.repeat(500), 'pt');
  assert.ok(prompt.endsWith('x'.repeat(200)));
  assert.ok(!prompt.endsWith('x'.repeat(201)));
});

test('the Portuguese lecture prompt is sent only for Portuguese', () => {
  assert.match(buildPrompt('', 'pt'), /português do Brasil/u);
  assert.equal(buildPrompt('', 'en'), '');
  assert.equal(buildPrompt('previous text', 'es'), 'previous text');
});

test('sends language, suppress_nst, previous context and no Authorization to a local server', async () => {
  const requests = [];
  await withServer(
    async (request, response) => {
      const chunks = [];
      for await (const part of request) chunks.push(part);
      requests.push({ headers: request.headers, body: Buffer.concat(chunks).toString('latin1') });
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ text: ` texto ${requests.length} ` }));
    },
    async (url) => {
      const results = await transcribe([chunk(0), chunk(10)], { url, language: 'pt' });
      assert.deepEqual(results.map((item) => item.text), ['texto 1', 'texto 2']);
    },
  );
  assert.equal(requests[0].headers.authorization, undefined);
  assert.match(requests[0].body, /name="suppress_nst"\r\n\r\ntrue/u);
  assert.match(requests[0].body, /name="language"\r\n\r\npt/u);
  assert.match(requests[1].body, /texto 1/u);
});

test('sends Authorization and omits suppress_nst when an api key is given', async () => {
  let seen;
  await withServer(
    async (request, response) => {
      const chunks = [];
      for await (const part of request) chunks.push(part);
      seen = { headers: request.headers, body: Buffer.concat(chunks).toString('latin1') };
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ text: 'ok' }));
    },
    async (url) => {
      await transcribe([chunk(0)], { url, language: 'pt', apiKey: 'test-key' });
    },
  );
  assert.equal(seen.headers.authorization, 'Bearer test-key');
  assert.doesNotMatch(seen.body, /suppress_nst/u);
});

test('fails on a non-2xx response', async () => {
  await withServer(
    (_, response) => {
      response.statusCode = 500;
      response.end();
    },
    async (url) => {
      await assert.rejects(transcribe([chunk(0)], { url, language: 'pt' }), /HTTP 500/u);
    },
  );
});
