# process-video

Claude Code plugin that lets Claude understand a video or an audio file.

Claude reads text and images, not video. This plugin translates a video into both: it transcribes the audio with Whisper running on your machine, takes screenshots along the timeline, and writes a Markdown file that interleaves them by timestamp. Claude then reads that file and looks at the screenshots, so it knows what was said and what was on screen, and can summarize the video, answer questions about it or act on it. Audio-only files (voice messages, podcasts) get the transcript without screenshots.

## Installation

### Requirements

| | Windows | macOS |
| --- | --- | --- |
| Hardware | NVIDIA GPU, driver with CUDA 13 support | Apple Silicon |
| Runtime | Node 22+, Docker Desktop with WSL2 GPU support | Node 22+, Homebrew |
| Whisper | `ghcr.io/ggml-org/whisper.cpp:main-cuda` image, about 2.3 GB compressed | `whisper-server` from `brew install whisper-cpp`, Metal |
| ffmpeg | inside the Docker image | `brew install ffmpeg` |
| Model | `ggml-large-v3-q5_0.bin`, about 1.1 GB | same |

macOS does not use Docker because containers there cannot reach the GPU (Metal), so Whisper would run on CPU only. On both systems the Whisper server lives only for the duration of a job.

### 1. Plugin

In Claude Code:

```
/plugin marketplace add Matt-Ferraz/process-video
/plugin install process-video@process-video-claude
```

From a shell, the same is `claude plugin marketplace add Matt-Ferraz/process-video` and `claude plugin install process-video@process-video-claude`.

When the plugin is enabled, Claude Code asks for two options (change them later in `/config`):

- `model_dir`: the **folder** that holds `ggml-large-v3-q5_0.bin`, not the path of the file.
- `max_shots`: the ceiling for the screenshots Claude takes per video. Default 100, up to 600.

If the repository is private for you, the machine needs git access to it: an SSH key loaded in `ssh-agent`, or an HTTPS credential stored by the git credential helper (`gh auth login`, then `gh auth setup-git`). Without an SSH key, set `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1`.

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

If you already have `ggml-large-v3-q5_0.bin`, point `model_dir` at its folder. Otherwise download it with the plugin's script, which checks the file against a pinned SHA-256:

```bash
node scripts/install-model.mjs --model-dir "/path/to/models"
```

Run it from a clone of this repository, or from the installed plugin folder (`~/.claude/plugins/cache/process-video-claude/process-video/<version>/`). Then set `model_dir` to the same folder.

When `model_dir` is empty, the model is looked up in the `PROCESS_VIDEO_MODEL_DIR` environment variable, then in `~/.cache/process-video/models`.

### 4. Check

```bash
node scripts/env.mjs --model-dir "/path/to/models"
```

`plan.problems` must be empty. Or just ask Claude to process a video: the skill runs this check first and tells you what is missing.

### Updating

Installed plugins do not follow the repository on their own. To get a new version:

```bash
claude plugin marketplace update process-video-claude
claude plugin update process-video@process-video-claude
```

Then restart Claude Code.

### Let Claude install it

Paste this into Claude Code on the machine where you want the plugin:

```
Install the Claude Code plugin process-video from the marketplace Matt-Ferraz/process-video and get it working on this machine. Follow the Installation section of https://github.com/Matt-Ferraz/process-video/blob/main/README.md.
1. Detect the OS. Check node -v (22 or newer). On Windows check docker info and nvidia-smi; on macOS check brew -v and that it is Apple Silicon.
2. Show me every install or download with its size and wait for my yes before running it: docker pull ghcr.io/ggml-org/whisper.cpp:main-cuda (about 2.3 GB) on Windows, brew install whisper-cpp ffmpeg on macOS, and the model ggml-large-v3-q5_0.bin (about 1.1 GB). Ask me first whether I already have the model somewhere.
3. Install the plugin with claude plugin marketplace add Matt-Ferraz/process-video and claude plugin install process-video@process-video-claude.
4. If the model is missing, download it with node <plugin folder>/scripts/install-model.mjs --model-dir "<folder>" into a folder I approve.
5. Run node <plugin folder>/scripts/env.mjs --model-dir "<folder>" and fix what plan.problems reports.
6. Tell me to set model_dir to that folder (the folder, not the .bin file) in /config and to restart Claude Code.
```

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

Timestamps come from the pause cuts, not from Whisper, whose own timestamps drift on long audio.

### Output

```
<video name>-transcript/
  transcricao.md     # one "## [hh:mm:ss]" entry per segment or interval screenshot
  prints/001.jpg ... # referenced from the Markdown by relative path
  segments.json      # raw segments with start/end seconds and text
```

## The model

Transcription runs [Whisper large-v3](https://huggingface.co/openai/whisper-large-v3), the speech recognition model by OpenAI ([announcement](https://openai.com/index/whisper/), [paper](https://arxiv.org/abs/2212.04356), [code](https://github.com/openai/whisper)), through [whisper.cpp](https://github.com/ggml-org/whisper.cpp), a C/C++ port that runs it on CUDA, Metal or CPU. The file is `ggml-large-v3-q5_0.bin` from the [whisper.cpp model repository](https://huggingface.co/ggerganov/whisper.cpp): large-v3 converted to the ggml format and quantized to 5 bits, which brings it to about 1.1 GB with little loss in accuracy. On Windows the server comes from the official [whisper.cpp CUDA image](https://github.com/ggml-org/whisper.cpp/pkgs/container/whisper.cpp). Licenses: the Whisper code and whisper.cpp are MIT; the large-v3 weights are Apache 2.0 on their Hugging Face model card.

`--model openai` uses the OpenAI transcription API instead, with `OPENAI_API_KEY` from the environment.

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

## Usage

Attach the video or paste its path and ask, for example: "summarize this video and list the decisions taken in it". The scripts also run by hand from a clone:

```bash
node scripts/probe.mjs path/to/video.mp4 --model-dir "/path/to/models"
node scripts/process-video.mjs path/to/video.mp4 --model-dir "/path/to/models" --max-shots 80
```

`probe.mjs` also takes `--ceiling` (default 100), `--context-window` (default 200000), `--images-in-conversation` (default 0) and `--model local|openai`. If a run is interrupted and a container or server is left behind, `node scripts/backend.mjs stop` removes only what the plugin started. `PROCESS_VIDEO_IMAGE` overrides the Docker image.

| Flag | Default | Meaning |
| --- | --- | --- |
| `--out` | `<video dir>/<name>-transcript` | Output folder |
| `--model` | `local` | `local`, or `openai` to use the OpenAI transcription API with `OPENAI_API_KEY` from the environment |
| `--language` | `pt` | Spoken language as a two-letter Whisper code (`pt`, `en`, `es`); `pt` also sends the Portuguese lecture prompt |
| `--max-shots` | `60` | Number of screenshots; the skill passes the count Claude chose from `probe.mjs`. The periodic interval is chosen automatically to spread them (at least 1 s). `0` takes no screenshots (transcript only) |
| `--shot-interval` | auto | Minimum seconds between periodic screenshots; the cap can only widen it. `0` means no periodic shots |
| `--shot-offset` | `1` | Seconds after a segment starts for its screenshot |
| `--audio-only` | auto | No screenshots, timestamp and text only. On by itself when the input has no video stream (a voice message `.m4a`, an `.mp3`) |
| `--model-dir` | plugin option, then `PROCESS_VIDEO_MODEL_DIR`, then `~/.cache/process-video/models` | Folder with the model |

## Limits

- Image limits: the API takes at most 100 images per request on 200k-context models (600 on others), counted across the whole conversation including earlier tool results, and 20 per message on claude.ai. The skill passes the images already in the conversation to `probe.mjs`, so a second video in the same conversation gets fewer screenshots.
- One run at a time: the Docker container has a fixed name.
- With `--language pt` (the default) each segment is sent with a prompt tuned for Portuguese lectures; other languages get only the end of the previous segment as context.
- Whisper large-v3 q5_0 can hallucinate on very short trailing audio; a final segment under 8 seconds is merged into the previous one to avoid it.
- The macOS path has not been run end to end yet.
- Token numbers are estimates (4 characters per token for text); nothing here reads real usage.

## Development

Zero npm dependencies.

```bash
npm test
```

Architecture, decisions and what is verified are in `CLAUDE.md`.

## License

Apache License 2.0, see `LICENSE` and `NOTICE`. Redistributions must keep the copyright notice. The model and the Whisper code have their own licenses, listed in the Model section.
