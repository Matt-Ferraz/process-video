# process-video-claude

Claude Code plugin that lets Claude understand a video.

Claude reads text and images, not video. This plugin translates a video into both: it transcribes the audio with Whisper running on your machine, takes screenshots along the timeline, and writes a Markdown file that interleaves them by timestamp. Claude then reads that file and looks at the screenshots, so it knows what was said and what was on screen, and can summarize the video, answer questions about it or act on it.

## How it works

You attach a video in Claude Code, or paste its path, and ask something about it. The `process-video` skill then:

1. Probes the file and the environment (`scripts/probe.mjs`): length, video or audio, resolution, and a token estimate with a recommended screenshot count. It stops with the exact command to run if something is missing, and never installs or downloads anything by itself.
2. Claude picks the screenshot count (the recommendation unless the content calls for fewer) and tells you the length, the count and the estimated tokens before running.
3. Starts a Whisper server for the job, unless one is already answering on `127.0.0.1:8178`, which is reused and left alone.
4. Extracts the audio (16 kHz mono) with ffmpeg and cuts it at speech pauses into 6 to 25 second segments.
5. Transcribes each segment, passing the end of the previous one as context.
6. Takes screenshots with the long edge at 1280 px (portrait clips stay 720x1280, small videos are not upscaled): one a second into each segment, plus periodic ones in between so screen recordings that change without speech are still covered. The interval between periodic shots is chosen so the whole chosen count is spread over the whole timeline.
7. Writes `transcricao.md` (with the token estimate in its header) and `prints/` next to the video, and stops the server it started.
8. Claude reads the Markdown and every screenshot, answers you, and states the token estimate.

## Token cost

Only reading the result costs tokens; transcription and screenshots run outside the model. All numbers are estimates:

- A screenshot costs `ceil(width / 28) x ceil(height / 28)` tokens: 1,196 at 1280x720 or 720x1280, more for 4:3 and near-square sources (1,748 at 1280x1046).
- The transcript costs about 600 tokens per video minute (376 to 1,010 measured, by how much is said).
- The skill text and the tool calls add about 3k per run.

The screenshot count is the lever. `probe.mjs` recommends the largest count that fits half of Claude's context window, the per-conversation image limit (100 images on 200k-context models, 600 on larger ones), the `max_shots` ceiling and one shot per second. On a 200k context that is about 80 screenshots, so a 2 minute video gets one every 2 seconds and a 30 minute one about every 25 seconds, for roughly 100k tokens either way.

Measured on Windows (RTX 4060) with the recommended count:

| Video | Length | Source | Screenshots | Tokens per screenshot | Transcript tokens/min | Total tokens | Total tokens/min |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Screen recording | 2.2 min | 1920x1080 | 78 | 1,196 | 616 | 97,192 | 44,145 |
| Screen recording | 2.9 min | 1920x1080 | 69 | 1,196 | 480 | 86,450 | 30,073 |
| Screen recording | 5.0 min | 1920x1080 | 77 | 1,196 | 381 | 96,543 | 19,312 |
| Screen recording | 0.6 min | 1704x1392 | 24 | 1,748 | 692 | 44,900 | 77,521 |
| macOS screen recording | 1.2 min | 3420x2224 | 48 | 1,380 | 703 | 69,621 | 58,679 |
| Portrait clip | 1.0 min | 720x1280 | 60 | 1,196 | 813 | 75,119 | 75,173 |

Tokens per minute fall as videos get longer, because the screenshot count is bounded by the context window, not by the length. The probe estimate landed within 3% of the measured total. Transcription took 10 to 18 seconds per video minute on videos of 2 to 5 minutes, more on clips under a minute where starting the container dominates.

Timestamps come from the pause cuts, not from Whisper, whose own timestamps drift on long audio.

## Output

```
<video name>-transcript/
  transcricao.md     # one "## [hh:mm:ss]" entry per segment or interval screenshot
  prints/001.jpg ... # referenced from the Markdown by relative path
  segments.json      # raw segments with start/end seconds and text
```

## Requirements

| | Windows | macOS |
| --- | --- | --- |
| Hardware | NVIDIA GPU, driver with CUDA 13 support | Apple Silicon |
| Runtime | Node 22+, Docker Desktop with WSL2 GPU support | Node 22+, Homebrew |
| Whisper | `ghcr.io/ggml-org/whisper.cpp:main-cuda` image, about 2.3 GB compressed | `whisper-server` from `brew install whisper-cpp`, Metal |
| ffmpeg | inside the Docker image | `brew install ffmpeg` |
| Model | `ggml-large-v3-q5_0.bin`, about 1.1 GB | same |

macOS does not use Docker because containers there cannot reach the GPU (Metal), so Whisper would run on CPU only. On both systems the server lives only for the duration of the job.

## Installation

### 1. Plugin

The repository is private, so the machine needs git access to it: an SSH key loaded in `ssh-agent`, or an HTTPS credential stored by the git credential helper (`gh auth login` then `gh auth setup-git`). Without an SSH key, set `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1`.

In Claude Code:

```
/plugin marketplace add Matt-Ferraz/process-video-claude
/plugin install process-video@process-video-claude
```

### 2. Whisper and ffmpeg

Windows, with Docker Desktop running:

```bash
docker pull ghcr.io/ggml-org/whisper.cpp:main-cuda
```

macOS:

```bash
brew install whisper-cpp ffmpeg
```

### 3. Model

The plugin has two options. `max_shots` (default 100, up to 600) is the ceiling for the screenshots Claude chooses per video. `model_dir` is the folder that holds `ggml-large-v3-q5_0.bin`. Claude Code asks for it when the plugin is enabled, and you can change it later in `/config`. If you already have the file somewhere, point the option at its folder instead of downloading it again.

When the option is empty, the model is looked up in the `PROCESS_VIDEO_MODEL_DIR` environment variable, then in `~/.cache/process-video/models`. Setting the variable instead of the option:

Windows:

```bash
setx PROCESS_VIDEO_MODEL_DIR "C:\path\to\models"
```

macOS (zsh):

```bash
echo 'export PROCESS_VIDEO_MODEL_DIR="$HOME/path/to/models"' >> ~/.zshrc
```

Restart Claude Code afterwards so it sees the variable.

To download the model instead, from a clone of this repository (the file is checked against a pinned SHA-256; without `--model-dir` it goes to `PROCESS_VIDEO_MODEL_DIR` or `~/.cache/process-video/models`):

```bash
node scripts/install-model.mjs --model-dir "/path/to/models"
```

### 4. Check

From a clone of this repository, pass the same folder you gave the plugin option (leave the flag out if you use the environment variable):

```bash
node scripts/env.mjs --model-dir "/path/to/models"
```

`plan.problems` must be empty. You can also just ask Claude to process a video: the skill runs this check first and tells you what is missing.

## Usage

Attach the video or paste its path and ask, for example: "summarize this video and list the decisions taken in it". The skill can also run by hand from a clone:

```bash
node scripts/process-video.mjs path/to/video.mp4 --model-dir "/path/to/models"
```

| Flag | Default | Meaning |
| --- | --- | --- |
| `--out` | `<video dir>/<name>-transcript` | Output folder |
| `--model` | `local` | `local`, or `openai` to use the OpenAI transcription API with `OPENAI_API_KEY` from the environment |
| `--language` | `pt` | Spoken language |
| `--shot-offset` | `1` | Seconds after a segment starts for its screenshot |
| `--max-shots` | `60` | Number of screenshots; the skill passes the count Claude chose from `probe.mjs`. The periodic interval is chosen automatically to spread them (at least 1 s). `0` removes the cap |
| `--shot-interval` | auto | Minimum seconds between periodic screenshots; the cap can only widen it. `0` means no periodic shots |
| `--audio-only` | auto | No screenshots, timestamp and text only. On by itself when the input has no video stream (a voice message `.m4a`, an `.mp3`) |
| `--model-dir` | plugin option, then `PROCESS_VIDEO_MODEL_DIR`, then `~/.cache/process-video/models` | Folder with the model |

## Limits

- Image limits: the API takes at most 100 images per request on 200k-context models (600 on others), counted across the whole conversation including earlier tool results, and 20 per message on claude.ai. The skill passes the images already in the conversation to `probe.mjs`, so a second video in the same conversation gets fewer screenshots.
- One run at a time: the Docker container has a fixed name.
- The transcription prompt is tuned for Portuguese lectures.
- Whisper large-v3 q5_0 can hallucinate on very short trailing audio; a final segment under 8 seconds is merged into the previous one to avoid it.
- The macOS path has not been run end to end yet.
- Token numbers are estimates (4 characters per token for text); nothing here reads real usage.

## Development

Zero npm dependencies.

```bash
npm test
```

Architecture, decisions and what is verified are in `CLAUDE.md`.
