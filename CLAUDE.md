# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Claude Code plugin (repo root is plugin) with one skill, `process-video`. Video-to-Claude translator: scripts turn video into `transcricao.md` (speech by timestamp) plus `prints/*.jpg`, then skill has Claude read Markdown and look at screenshots to digest video. Markdown is only report; no HTML output on purpose (nobody reads it through Claude and base64 images would cost about 1M tokens for 3 minutes). Zero npm dependencies, Node >= 22, plain `.mjs`.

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

No lint or formatter configured; match surrounding style.

## Architecture

Skill runs `probe.mjs` first (`env.mjs` + ffprobe through `media.mjs` + `planBudget` in `tokens.mjs`), picks screenshot count, then runs `process-video.mjs` with `--max-shots`.

`process-video.mjs` orchestrates: `env.mjs` (detect + `choosePlan`) -> `backend.mjs` (start) -> `media.mjs` (ffmpeg audio) -> `segment.mjs` -> `transcribe.mjs` -> `timeline.mjs` -> `media.mjs` (screenshots) -> `report.mjs` (Markdown) -> `tokens.mjs` (estimate in final JSON), with `stopBackend` in `finally` and SIGINT/SIGTERM handlers.

Backend matrix, decided by `choosePlan` (pure function, unit-tested):

| Situation | Backend | ffmpeg |
| --- | --- | --- |
| Server already answers `http://127.0.0.1:8178/health` | reused, never stopped | per OS below |
| Windows | Docker, NVIDIA GPU, image `ghcr.io/ggml-org/whisper.cpp:main-cuda`, started per job, removed at end | inside image (`docker exec` on running container, `docker run --rm` otherwise) |
| macOS (Apple Silicon) | native Homebrew `whisper-server` (`brew install whisper-cpp`), killed at end. Docker on Mac has no Metal, so never used | `brew install ffmpeg` |
| `--model openai` | none | per OS |

Rules easy to break:

- Only stop what this skill started. Server already on :8178 belongs to user (Aula extension uses same port and GPU while recording class).
- Take timestamps from segment cuts, never from Whisper's internal timestamps, which drift on long windows.
- Segmentation: 16 kHz mono, 100 ms frames, silence threshold = max(0.004, 8% of p90 energy), pause >= 0.4 s, segments 6 to 25 s, final segment shorter than 8 s gets merged into previous one (large-v3 q5_0 hallucinates "Legenda ..." on short last chunk).
- Server API is OpenAI style: `POST /v1/audio/transcriptions`, multipart `file`, `model`, `language`, `response_format=json`, `suppress_nst=true` (local only), `prompt` = fixed Portuguese lecture prompt (only when `--language pt`) + last 200 chars of previous segment. No Authorization header for local.
- Model `ggml-large-v3-q5_0.bin` lives outside repo. Folder precedence: `--model-dir`, then `PROCESS_VIDEO_MODEL_DIR`, then `~/.cache/process-video/models`. Plugin `userConfig` option `model_dir` reaches scripts only through `--model-dir "${user_config.model_dir}"` written in SKILL.md: Claude Code substitutes it in skill content, but plugin options are not exported to commands run through Bash tool. `setModelDir` ignores empty or unsubstituted value (`${...}`). Models and binaries are gitignored. Same file Aula extension uses can be shared by pointing `PROCESS_VIDEO_MODEL_DIR` at its `local-server/models`.
- In Docker host video directory is mounted read-only at `/in`, output directory at `/out` (nested inside video dir by default, so `containerPath` picks longest matching host path). Image entrypoint is `bash -c`, so server command is one string.
- In Git Bash, running `whisper-server` or `docker` by hand needs `MSYS_NO_PATHCONV=1`, otherwise `/v1/...` and `/models` become Windows paths (404). Scripts set it for own children.
- `OPENAI_API_KEY` comes only from environment. Never write it to file.
- Skill never pulls Docker image or downloads model by itself: `choosePlan` reports them as problems with command and size.

## Repo conventions

Bump `version` in `.claude-plugin/plugin.json` on every change that should reach installed copies: set `version` pins users to it, so unchanged version means no update. Repo is `Matt-Ferraz/process-video`; marketplace `name` stays `process-video-claude` (install id `process-video@process-video-claude`), because changing it breaks existing installs. `claude plugin validate .` must pass; its one warning (this CLAUDE.md at plugin root is not loaded as context) is expected, since this file is for working on repo.

Conventional Commits, one branch per change, PR, merge only when asked. No co-author or generated-by trailers anywhere. No comments in code. Write docs, commits and code in English.

## Verified and not verified

Verified: unit tests; `env.mjs` detection on Windows; full Docker pipeline on Windows (RTX 4060, driver 610.88) on 2 min 12 s h264 + Opus video: 15 segments in about 31 s, container removed at end. `main-cuda` image (2.26 GB compressed, CUDA 13.0 runtime, needs driver >= 580) has `whisper-server` at `/app/build/bin` and `/usr/bin/ffmpeg`.

Not verified yet (update this section when done):

- Whole macOS native path.
- `${user_config.max_shots}` substitution inside installed skill (`model_dir` was confirmed: 0.2.0 installed from private repo processed video on Windows).
- Whether attached video reaches skill as usable file path.
- Reuse of already running server on :8178 (covered by unit test only).
- `--model openai`.

## Known problems

- ffmpeg builds found on bare Windows box are unreliable: Playwright one cannot open MP4, BlueStacks one cannot decode Opus. That is why Windows uses container's ffmpeg.
- large-v3 q5_0 can hallucinate on short trailing chunks; merge rule above is mitigation.

## Screenshots

`timeline.mjs` (`planTimeline`) merges speech segments (screenshot at start + `--shot-offset`) with periodic shots. Periodic entries have empty text and render image-only; one closer than interval/2 to segment shot is dropped.

Density: `--max-shots` (default 60, `0` = no screenshots, same path as audio-only; skill passes count chosen from `probe.mjs`) caps total and `planTimeline` bisects for smallest interval (0.1 s steps, floor 1 s) that fits, so short videos are dense and long ones spread over whole timeline. Explicit `--shot-interval` is floor the cap can only widen; `0` disables periodic shots. With no cap and no interval, interval is 5 s. If speech segments alone exceed cap, they are thinned evenly (first and last kept). Audio-only input: after extracting audio, `hasVideoStream` runs ffmpeg with `-map 0:V:0` (capital `V` skips cover art) and treats "matches no streams" as no video; then `planTimeline` and every screenshot are skipped, no `prints/` is created and Markdown has timestamp and text only. `--audio-only` forces it. Cap exists because API takes 100 images per request on 200k-context models (600 on others), counted over whole conversation, and 20 per message on claude.ai; each 1280x720 shot costs about 1,196 tokens.

## Token estimates

`tokens.mjs`. Images cost `ceil(w/28) x ceil(h/28)` (vision docs, patch rule; 1,196 at 1280x720). Screenshots are scaled so long edge is at most 1280 with no upscale (`SHOT_SCALE` in `media.mjs`, evaluated after autorotate); never compute their size from ffprobe width/height, which ignores rotation. Text is `chars / 4` (`CHARS_PER_TOKEN`).

- Before run, `planBudget` predicts: transcript at `TEXT_TOKENS_PER_MINUTE` (600, calibrated on 9 Portuguese videos, measured range 376 to 1,010), screenshots at predicted shot size, overhead = SKILL.md tokens + `TOOL_OVERHEAD_TOKENS`. `recommendedShots` = min(ceiling from plugin option `max_shots` (default 100, max 600), half the context window, 100 images per conversation on 200k context or 600 above, one per second), minus images already in conversation.
- After run, `measuredTokens` uses Markdown actually written and real JPEG sizes (`jpegSize`); result goes into Markdown header and `tokenEstimate` in final JSON.
- Measured: prediction is within 3% of post-run number once `planTimeline` steps at 0.1 s (at 0.5 s it fell 15 to 30% short of recommended count). With recommended count on 200k context, video costs about 75k to 100k tokens whatever its length.

## Wanted later

Screenshots on scene changes, not only per segment and per interval.