# process-video-claude

Claude Code plugin that transcribes a video with local Whisper and writes an HTML and Markdown report with timestamps and one screenshot per segment.

## Install

```bash
/plugin marketplace add Matt-Ferraz/process-video-claude
/plugin install process-video@process-video-claude
```

## Requirements

Node 22 or newer on both systems.

### Windows

- Docker Desktop with WSL2 and an NVIDIA GPU.
- `docker pull ghcr.io/ggml-org/whisper.cpp:main-cuda` (about 2.3 GB compressed, needs an NVIDIA driver that supports CUDA 13).
- The Whisper model, see below.

### macOS (Apple Silicon)

```bash
brew install whisper-cpp ffmpeg
```

## Model

`ggml-large-v3-q5_0.bin` goes in `~/.cache/process-video/models`, or in the folder set by `PROCESS_VIDEO_MODEL_DIR`.

```bash
node scripts/install-model.mjs
```

The download is checked against a pinned SHA-256.

## Use

Ask Claude to process a video, or run it directly:

```bash
node scripts/process-video.mjs path/to/video.mp4
```

Output goes to `path/to/video-transcript/` (`transcricao.html`, `transcricao.md`, `prints/`).

| Flag | Default | Meaning |
| --- | --- | --- |
| `--out` | `<video dir>/<name>-transcript` | Output folder |
| `--model` | `local` | `local` or `openai` (needs `OPENAI_API_KEY` in the environment) |
| `--language` | `pt` | Spoken language |
| `--shot-offset` | `1` | Seconds after a segment starts for its screenshot |
| `--shot-interval` | `5` | Also take a screenshot every N seconds, interleaved by time. `0` disables |
| `--no-html` | off | Skip `transcricao.html` |

The backend starts for the job and stops right after. A server already running on port 8178 is reused and left running.

## Development

```bash
npm test
```

See `CLAUDE.md` for architecture and decisions.
