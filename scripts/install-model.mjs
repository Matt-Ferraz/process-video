import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { MODEL_FILE, modelDir, setModelDirFromArgs } from './env.mjs';

const MODEL_URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${MODEL_FILE}`;
const SHA256 = 'd75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1';

async function sha256(file) {
  const hash = createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

setModelDirFromArgs(process.argv.slice(2));
const target = path.join(modelDir(), MODEL_FILE);
fs.mkdirSync(modelDir(), { recursive: true });

if (fs.existsSync(target) && (await sha256(target)) === SHA256) {
  console.log(`model already installed: ${target}`);
  process.exit(0);
}

const partial = `${target}.part`;
const response = await fetch(MODEL_URL);
if (!response.ok) throw new Error(`download failed: HTTP ${response.status}`);
await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(partial));

if ((await sha256(partial)) !== SHA256) {
  fs.rmSync(partial, { force: true });
  throw new Error('SHA-256 mismatch, download discarded');
}
fs.renameSync(partial, target);
console.log(`model installed: ${target}`);
