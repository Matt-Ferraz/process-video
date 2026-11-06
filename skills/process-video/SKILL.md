---
name: process-video
description: Use when the user wants a video file (mp4 or similar) transcribed, summarized from its audio, or turned into a report with timestamps and screenshots. Runs Whisper locally, no cloud needed.
---

# process-video

Transcribes a video with a local Whisper server and writes `transcricao.html` (self-contained) and `transcricao.md` next to the video, with one screenshot per speech segment.

## Steps

1. Get the video path from the user. Ask for nothing else unless a parameter below matters.
2. Check the environment:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/env.mjs"
   ```

   Read `plan.problems`. If it is not empty, show each problem to the user and stop. Never run `docker pull`, `brew install` or the model download without the user's approval: state the command and the size first (Docker image about 2.3 GB compressed, model about 1.1 GB).
3. Run the pipeline:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/process-video.mjs" "<video>" [--out <dir>] [--model local|openai] [--language pt] [--shot-offset 1] [--shot-interval 5]
   ```

   It starts the backend if needed, transcribes, takes screenshots, writes the report, and stops only what it started. Progress goes to stderr, the final JSON (`outDir`, `html`, `markdown`, `segments`) to stdout.
4. Tell the user where the report is. If the run was interrupted and a container or server may be left behind, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/backend.mjs" stop`.

## Parameters

| Flag | Default | Meaning |
| --- | --- | --- |
| `--out` | `<video dir>/<video name>-transcript` | Output folder |
| `--model` | `local` | `local` uses the local Whisper server, `openai` uses the OpenAI API with `OPENAI_API_KEY` from the environment |
| `--language` | `pt` | Spoken language code |
| `--shot-offset` | `1` | Seconds after the segment start for the screenshot |
| `--shot-interval` | `5` | Also take a screenshot every N seconds, interleaved by time (image-only entries). `0` disables. A periodic shot closer than N/2 seconds to a segment shot is skipped. Useful for screen recordings where the picture changes without speech |
| `--no-html` | off | Skip `transcricao.html` (the Markdown and `prints/` are still written) |

## Token cost

Measured on one video (2:52, 20 segments, 35 screenshots at 1280x720). The final JSON carries `estimateTokens` (`textTokens`, `imageTokens`, `textPerMinute`, `imagesPerMinute`), a rough estimate: tell the user these numbers when you report.

| Step | Tokens |
| --- | --- |
| Audio extraction, Whisper, screenshots, writing the `.html` and `.md` | 0 (runs outside the model) |
| Fixed: this SKILL.md, `env.mjs`, `process-video.mjs` | about 2-3k per run |
| stdout of `process-video.mjs` (one line per segment) | about 550 per video minute |
| Reading `transcricao.md` | about 420 per video minute, duplicates the stdout, read only if something is missing |
| Looking at the screenshots | about 1,230 per screenshot; with `--shot-interval 5` about 12 per minute, so about 15k per video minute |
| Reading `transcricao.html` | never: about 3.9 MB for 3 minutes, about 1M tokens |

Text only is about 1k per video minute; viewing every screenshot is about 16k.

## Rules

- Never open `transcricao.html`. Look at screenshots only when the user asks, and prefer a sample (a few `prints/*.jpg`) over all of them.
- A server already answering on `http://127.0.0.1:8178/health` is reused and never stopped.
- Windows uses Docker with the NVIDIA GPU, macOS uses the native Homebrew `whisper-server`. Both are stopped when the transcription ends.
- Never print or write `OPENAI_API_KEY`.
- The model lives outside the repo: `PROCESS_VIDEO_MODEL_DIR` or `~/.cache/process-video/models`. Install with `node "${CLAUDE_PLUGIN_ROOT}/scripts/install-model.mjs"` after the user approves the download.
