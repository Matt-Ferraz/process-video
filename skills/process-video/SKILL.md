---
name: process-video
description: Use when the user attaches a video or gives a path to one (mp4, mov, mkv, webm) and wants Claude to watch it, understand it, summarize it, answer questions about it or transcribe it. Also for audio-only files such as voice messages (m4a, mp3, wav, ogg, opus). Turns the video into a Markdown transcript with timestamped screenshots that Claude then reads, so Claude can digest both what is said and what is shown. Runs Whisper locally.
---

# process-video

Claude cannot watch video. This skill translates one into something Claude can read: a Markdown file with the speech transcribed by timestamp, plus JPEG screenshots taken at each speech segment and at a fixed interval. After the pipeline runs, you read the Markdown and look at the screenshots yourself, then answer the user from both. An input with no video stream (a voice message, a podcast) is detected and transcribed without screenshots.

## Steps

1. Get the video path: the path the user typed, or the path of the attached file. Ask for nothing else unless a parameter below matters.
2. Check the environment:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/env.mjs" --model-dir "${user_config.model_dir}"
   ```

   Read `plan.problems`. If it is not empty, show each problem to the user and stop. Never run `docker pull`, `brew install` or the model download without the user's approval: state the command and the size first (Docker image about 2.3 GB compressed, model about 1.1 GB).
3. Run the pipeline:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/process-video.mjs" "<video>" --model-dir "${user_config.model_dir}" --max-shots "${user_config.max_shots}" [--out <dir>] [--model local|openai] [--language pt] [--shot-offset 1] [--shot-interval <s>] [--audio-only]
   ```

   It starts the backend if needed, transcribes, takes screenshots, writes `transcricao.md`, and stops only what it started. stderr carries progress only; stdout ends with one JSON line: `outDir`, `markdown`, `prints`, `audioOnly`, `segments`, `screenshots`, `estimateTokens`. When `audioOnly` is true, `prints` is null and `screenshots` is 0.
4. Digest the video:
   - Read `transcricao.md`. Each `## [hh:mm:ss]` entry has a screenshot reference (`prints/NNN.jpg`, relative to `outDir`) and, for speech segments, the transcript. Image-only entries are the interval screenshots. In an audio-only run the entries carry timestamp and text only: read the Markdown and skip the next two bullets.
   - Look at the screenshots with the Read tool, in order, pairing each one with its timestamp and the speech around it. The run already capped them at `max_shots` (default 60), spread over the whole video, so look at all of them, several Read calls per turn. If a manual run left more than 100, look at 100 evenly spaced ones and tell the user.
   - Build your understanding from both: what was said and what was on screen (code, slides, UI, terminal output, diagrams).
5. Answer the user's actual request from that understanding. Tell them where `transcricao.md` and `prints/` are, and the `estimateTokens` numbers. If the run was interrupted and a container or server may be left behind, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/backend.mjs" stop`.

## Parameters

| Flag | Default | Meaning |
| --- | --- | --- |
| `--out` | `<video dir>/<video name>-transcript` | Output folder |
| `--model` | `local` | `local` uses the local Whisper server, `openai` uses the OpenAI API with `OPENAI_API_KEY` from the environment |
| `--language` | `pt` | Spoken language code |
| `--shot-offset` | `1` | Seconds after the segment start for the screenshot |
| `--max-shots` | `60` | Upper bound of screenshots. Without `--shot-interval` the interval between periodic shots is chosen automatically (at least 1 s) as the smallest that keeps the total within this budget, so short videos get dense coverage and long ones get spread out. `0` removes the cap. Set from the plugin option `max_shots` |
| `--shot-interval` | auto | Minimum seconds between periodic screenshots (image-only entries). The cap can only widen it. `0` means no periodic shots. A periodic shot closer than N/2 seconds to a segment shot is skipped |
| `--audio-only` | auto | Skip every screenshot and write timestamp and text only. Turned on by itself when the input has no video stream (cover art does not count), so it is needed only to ignore the picture of a real video |

## Token cost

Everything up to writing the Markdown runs outside the model and costs nothing. What costs is reading the result:

| Step | Tokens |
| --- | --- |
| This SKILL.md and the two script runs | about 2-3k per run |
| Reading `transcricao.md` | about 420 per video minute |
| Looking at the screenshots | about 1,230 each at 1280x720, so at most `max_shots` x 1,230 (about 74k at 60) whatever the video length; 0 for audio only |

`estimateTokens` in the final JSON gives the estimate for the video at hand (`textTokens`, `imageTokens`, `textPerMinute`, `imagesPerMinute`).

## Rules

- A server already answering on `http://127.0.0.1:8178/health` is reused and never stopped.
- Windows uses Docker with the NVIDIA GPU, macOS uses the native Homebrew `whisper-server`. Both are stopped when the transcription ends.
- One run at a time: the Docker container has a fixed name, so a second run removes the first one's container.
- Never print or write `OPENAI_API_KEY`.
- The model lives outside the repo. Its folder comes from the plugin option `model_dir` (set with `/config` or when the plugin is enabled), passed as `--model-dir` in the commands above; when it is empty, `PROCESS_VIDEO_MODEL_DIR` or `~/.cache/process-video/models` is used. Always pass `--model-dir` exactly as written above. Install with `node "${CLAUDE_PLUGIN_ROOT}/scripts/install-model.mjs" --model-dir "${user_config.model_dir}"` after the user approves the download.
