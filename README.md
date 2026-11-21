# process-video-claude

Claude Code plugin that lets Claude understand a video.

Claude reads text and images, not video. This plugin translates a video into both: it transcribes the audio with Whisper running on your machine, takes screenshots along the timeline, and writes a Markdown file that interleaves them by timestamp. Claude then reads that file and looks at the screenshots, so it knows what was said and what was on screen, and can summarize the video, answer questions about it or act on it.

## How it works

You attach a video in Claude Code, or paste its path, and ask something about it. The `process-video` skill then:

1. Checks the environment (`scripts/env.mjs`) and stops with the exact command to run if something is missing. It never installs or downloads anything by itself.
2. Starts a Whisper server for the job, unless one is already answering on `127.0.0.1:8178`, which is reused and left alone.
3. Extracts the audio (16 kHz mono) with ffmpeg and cuts it at speech pauses into 6 to 25 second segments.
4. Transcribes each segment, passing the end of the previous one as context.
5. Takes a 1280 px wide screenshot one second into each segment, plus periodic ones in between so screen recordings that change without speech are still covered. The total is capped (60 by default) and the interval between periodic shots is chosen to fill that budget: a 2 minute video gets a shot every second or so, a 30 minute video gets one every 30 seconds or so, and either way Claude sees the whole timeline.
6. Writes `transcricao.md` and `prints/` next to the video, and stops the server it started.
7. Claude reads the Markdown and the screenshots and answers you.

Steps 1 to 6 run outside the model: the only cost is the skill text and the two script runs, about 2-3k tokens. Step 7 is where the tokens go: about 420 tokens per video minute for the text and about 1,230 per screenshot, so the screenshots cost at most `max_shots` x 1,230 (about 74k at the default 60) whatever the video length. The final JSON of the run carries an estimate for the video at hand.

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

The plugin has two options, `model_dir` and `max_shots` (see Usage). `model_dir` is the folder that holds `ggml-large-v3-q5_0.bin`. Claude Code asks for it when the plugin is enabled, and you can change it later in `/config`. If you already have the file somewhere, point the option at its folder instead of downloading it again.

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
| `--max-shots` | `60` | Cap on screenshots. The periodic interval is chosen automatically to fill it (at least 1 s). `0` removes the cap. Set by the plugin option `max_shots` |
| `--shot-interval` | auto | Minimum seconds between periodic screenshots; the cap can only widen it. `0` means no periodic shots |
| `--audio-only` | auto | No screenshots, timestamp and text only. On by itself when the input has no video stream (a voice message `.m4a`, an `.mp3`) |
| `--model-dir` | plugin option, then `PROCESS_VIDEO_MODEL_DIR`, then `~/.cache/process-video/models` | Folder with the model |

## Limits

- Image limits: the API takes at most 100 images per request on 200k-context models (600 on others), counted across the whole conversation including earlier tool results, and 20 per message on claude.ai. That is why `max_shots` tops out at 100 and defaults to 60: it leaves room for other images in the same conversation.
- One run at a time: the Docker container has a fixed name.
- The transcription prompt is tuned for Portuguese lectures.
- Whisper large-v3 q5_0 can hallucinate on very short trailing audio; a final segment under 8 seconds is merged into the previous one to avoid it.
- The macOS path has not been run end to end yet.
- Installing through the marketplace and the `model_dir` option reaching the scripts inside an installed plugin were not verified yet.

## Development

Zero npm dependencies.

```bash
npm test
```

Architecture, decisions and what is verified are in `CLAUDE.md`.
