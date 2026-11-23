# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Claude Code plugin (repo root is the plugin) with one skill, `process-video`. It is a video-to-Claude translator: the scripts turn a video into `transcricao.md` (speech by timestamp) plus `prints/*.jpg`, and the skill then has Claude read the Markdown and look at the screenshots to digest the video. The Markdown is the only report; there is no HTML output on purpose (nobody reads it through Claude and base64 images would cost about 1M tokens for 3 minutes). Zero npm dependencies, Node >= 22, plain `.mjs`.

## Commands

```bash
npm test                                   # node --test "tests/*.test.mjs"
node --test tests/segment.test.mjs         # single file
node scripts/env.mjs                       # detect environment and print the chosen plan
node scripts/probe.mjs <file>             # media info, token estimate and recommended screenshot count
node scripts/process-video.mjs <video>     # full pipeline
node scripts/backend.mjs stop              # kill a container/server this skill left behind
node scripts/install-model.mjs             # download the model with SHA-256 check
```

No lint or formatter is configured; match the surrounding style.

## Architecture

The skill runs `probe.mjs` first (`env.mjs` + ffprobe through `media.mjs` + `planBudget` in `tokens.mjs`), picks the screenshot count, then runs `process-video.mjs` with `--max-shots`.

`process-video.mjs` orchestrates: `env.mjs` (detect + `choosePlan`) -> `backend.mjs` (start) -> `media.mjs` (ffmpeg audio) -> `segment.mjs` -> `transcribe.mjs` -> `timeline.mjs` -> `media.mjs` (screenshots) -> `report.mjs` (Markdown) -> `tokens.mjs` (estimate in the final JSON), with `stopBackend` in `finally` and SIGINT/SIGTERM handlers.

Backend matrix, decided by `choosePlan` (pure function, unit-tested):

| Situation | Backend | ffmpeg |
| --- | --- | --- |
| Server already answers `http://127.0.0.1:8178/health` | reused, never stopped | per OS below |
| Windows | Docker, NVIDIA GPU, image `ghcr.io/ggml-org/whisper.cpp:main-cuda`, started per job, removed at the end | inside the image (`docker exec` on the running container, `docker run --rm` otherwise) |
| macOS (Apple Silicon) | native Homebrew `whisper-server` (`brew install whisper-cpp`), killed at the end. Docker on Mac has no Metal, so never used | `brew install ffmpeg` |
| `--model openai` | none | per OS |

Rules that are easy to break:

- Only stop what this skill started. A server already on :8178 belongs to the user (the Aula extension uses the same port and GPU while recording a class).
- Timestamps come from the segment cuts, never from Whisper's internal timestamps, which drift on long windows.
- Segmentation: 16 kHz mono, 100 ms frames, silence threshold = max(0.004, 8% of the p90 energy), pause >= 0.4 s, segments 6 to 25 s, a final segment shorter than 8 s is merged into the previous one (large-v3 q5_0 hallucinates "Legenda ..." on a short last chunk).
- Server API is OpenAI style: `POST /v1/audio/transcriptions`, multipart `file`, `model`, `language`, `response_format=json`, `suppress_nst=true` (local only), `prompt` = fixed Portuguese lecture prompt + last 200 chars of the previous segment. No Authorization header for local.
- Model `ggml-large-v3-q5_0.bin` lives outside the repo. Folder precedence: `--model-dir`, then `PROCESS_VIDEO_MODEL_DIR`, then `~/.cache/process-video/models`. The plugin `userConfig` option `model_dir` reaches the scripts only through `--model-dir "${user_config.model_dir}"` written in SKILL.md: Claude Code substitutes it in skill content, but plugin options are not exported to commands run through the Bash tool. An empty or unsubstituted value (`${...}`) is ignored by `setModelDir`. Models and binaries are gitignored. The same file the Aula extension uses can be shared by pointing `PROCESS_VIDEO_MODEL_DIR` at its `local-server/models`.
- In Docker the host video directory is mounted read-only at `/in`, the output directory at `/out` (nested inside the video dir by default, so `containerPath` picks the longest matching host path). The image entrypoint is `bash -c`, so the server command is one string.
- In Git Bash, running `whisper-server` or `docker` by hand needs `MSYS_NO_PATHCONV=1`, otherwise `/v1/...` and `/models` become Windows paths (404). The scripts set it for their own children.
- `OPENAI_API_KEY` comes only from the environment. Never write it to a file.
- The skill never pulls the Docker image or downloads the model by itself: `choosePlan` reports them as problems with the command and size.

## Repo conventions

Bump `version` in `.claude-plugin/plugin.json` on every change that should reach installed copies: a set `version` pins users to it, so an unchanged version means no update. `claude plugin validate .` must pass; its one warning (this CLAUDE.md at the plugin root is not loaded as context) is expected, since this file is for working on the repo.

Conventional Commits, one branch per change, PR, merge only when asked. No co-author or generated-by trailers anywhere. No comments in code. Docs, commits and code in English.

## Verified and not verified

Verified: unit tests; `env.mjs` detection on Windows; full Docker pipeline on Windows (RTX 4060, driver 610.88) on a 2 min 12 s h264 + Opus video: 15 segments in about 31 s, container removed at the end. The `main-cuda` image (2.26 GB compressed, CUDA 13.0 runtime, needs driver >= 580) has `whisper-server` at `/app/build/bin` and `/usr/bin/ffmpeg`.

Not verified yet (update this section when done):

- The whole macOS native path.
- `${user_config.max_shots}` substitution inside the installed skill (`model_dir` was confirmed: 0.2.0 installed from the private repo processed a video on Windows).
- Whether an attached video reaches the skill as a usable file path.
- Reuse of an already running server on :8178 (covered by unit test only).
- `--model openai`.

## Known problems

- ffmpeg builds found on a bare Windows box are unreliable: the Playwright one cannot open MP4, the BlueStacks one cannot decode Opus. That is why Windows uses the container's ffmpeg.
- large-v3 q5_0 can hallucinate on short trailing chunks; the merge rule above is the mitigation.

## Screenshots

`timeline.mjs` (`planTimeline`) merges speech segments (screenshot at start + `--shot-offset`) with periodic shots. Periodic entries have empty text and render image-only; one closer than interval/2 to a segment shot is dropped.

Density: `--max-shots` (default 60, `0` = no cap; the skill passes the count chosen from `probe.mjs`) caps the total and `planTimeline` bisects for the smallest interval (0.1 s steps, floor 1 s) that fits, so short videos are dense and long ones spread over the whole timeline. An explicit `--shot-interval` is a floor the cap can only widen; `0` disables periodic shots. With no cap and no interval the interval is 5 s. If the speech segments alone exceed the cap they are thinned evenly (first and last kept). Audio-only input: after extracting the audio, `hasVideoStream` runs ffmpeg with `-map 0:V:0` (capital `V` skips cover art) and treats "matches no streams" as no video; then `planTimeline` and every screenshot are skipped, no `prints/` is created and the Markdown has timestamp and text only. `--audio-only` forces it. The cap exists because the API takes 100 images per request on 200k-context models (600 on others), counted over the whole conversation, and 20 per message on claude.ai; each 1280x720 shot costs about 1,230 tokens.

## Token estimates

`tokens.mjs`. Images cost `ceil(w/28) x ceil(h/28)` (vision docs, patch rule; 1,196 at 1280x720). Screenshots are scaled so the long edge is at most 1280 with no upscale (`SHOT_SCALE` in `media.mjs`, evaluated after autorotate); never compute their size from ffprobe width/height, which ignores rotation. Text is `chars / 4` (`CHARS_PER_TOKEN`).

- Before the run, `planBudget` predicts: transcript at `TEXT_TOKENS_PER_MINUTE` (600, calibrated on 9 Portuguese videos, measured range 376 to 1,010), screenshots at the predicted shot size, overhead = SKILL.md tokens + `TOOL_OVERHEAD_TOKENS`. `recommendedShots` = min(ceiling from plugin option `max_shots` (default 100, max 600), half the context window, 100 images per conversation on 200k context or 600 above, one per second), minus images already in the conversation.
- After the run, `measuredTokens` uses the Markdown actually written and the real JPEG sizes (`jpegSize`); the result goes into the Markdown header and `tokenEstimate` in the final JSON.
- Measured: the prediction is within 3% of the post-run number once `planTimeline` steps at 0.1 s (at 0.5 s it fell 15 to 30% short of the recommended count). With the recommended count on a 200k context a video costs about 75k to 100k tokens whatever its length.

## Wanted later

Screenshots on scene changes, not only per segment and per interval.
