# VoxTale editor

A local video editor any agent can drive. It runs as an MCP server on a
loopback URL (`http://127.0.0.1:7820/mcp`) or over stdio, for Claude Code,
Codex, Cursor or any MCP client, against a folder of clips on your
machine. No account, no cloud service, no web app.

## Quick start

Mac:

```sh
brew install git bun ffmpeg-full uv
git clone https://github.com/voxtale/voxtale-editor ~/voxtale-editor
cd ~/voxtale-editor
bun install            # also runs bun run setup: .venv for the face finder and subject mask
bun run mcp            # http://127.0.0.1:7820/mcp; token in ~/.voxtale-editor/mcp-token
```

Windows: `winget install Git.Git Oven-sh.Bun Gyan.FFmpeg astral-sh.uv`,
then the same steps in PowerShell with `$HOME\voxtale-editor`.

Optional, once: `tools/fetch-parakeet.sh` (free local transcription, used
when `ASSEMBLYAI_API_KEY` is not set), `tools/fetch-object-model.sh`
(object picks), and `brew install yt-dlp` for `download` and live URLs.

Settings and keys: copy [.env.example](.env.example) to `.env` (all optional).

Connecting Claude Code, Codex and Cursor, stdio, tokens and keys:
[apps/editor-mcp/README.md](apps/editor-mcp/README.md).
Staged CLI workflow: [docs/usage.md](docs/usage.md).

## Video inbox

Drop footage, write a brief, and an agent edits it (`apps/inbox`):

1. `bun run inbox` watches `~/Movies/VoxTale Edits/Inbox/` (`bun run inbox install` runs it at login via launchd; `uninstall` removes it).
2. Drop the raw files there. Once they stop growing they move to `<date>-<slug>/raw/` (files dropped within 2 min share a folder) and you get a notification.
3. Fill in `<date>-<slug>/brief.md`: outputs (YouTube, X, Short, packaging), caption look, links to screenshot, A/V offset, style, notes. Add more footage to `raw/` meanwhile.
4. Change its first line to `status: ready`. Nothing runs before that. The runner (default: headless `claude -p` with this MCP configured) edits, writes `report.md`, and the line becomes `done` or `failed`.
5. Settings: `~/.config/voxtale-editor/inbox.json` (`root`, `runner`, `detached`, `notifyHook`, ...; `bun run inbox config` prints them).

## Layout

| Path | What |
|---|---|
| `src/` | Core package `voxtale-editor` (entrypoints in `src/package.json`; `voxtale-editor/mcp` is the server) |
| `src/video/` | Edit model, media/ffmpeg, transcript, beats, sfx, looks, render |
| `src/video/editor/` | Editor jobs, agent tools, rules, checks |
| `src/video/editor/agent/` | Agent tools, skill prompt, Remotion and HyperFrames renderers, sandbox images |
| `src/video/editor/local-mcp/` | The MCP server (stdio and loopback HTTP) |
| `src/video/graphics/` | Graphics planning and sandboxed render |
| `src/services/prompts.ts` | Versioned prompt registry |
| `src/native/` | Face finder and subject mask bridge (Python in `.venv`), start-up check |
| `packages/editdoc` | `@voxtale/editdoc`: edit document types, validation, exports (OTIO, FCPXML) |
| `packages/frames` | `@voxtale/frames`: filmstrips, frames, voice checks from local files |
| `apps/inbox` | Video inbox watcher: drop folder, brief, runner; launchd template in `tools/inbox/` |
| `apps/editor-mcp` | The MCP server entry and bundled fonts (Inter, Montserrat, Poppins, Oswald, display faces; see `THIRD_PARTY_NOTICES.md`) |
| `voxtale_native/` | Python face finder (OpenCV YuNet) and subject mask (U2-Net-p, for text behind the speaker); `models/` holds both models (in git) |
| `tests/` | Unit tests (`bun test tests`) |
| `bench/agenticvbench/` | Bench harness scripts only (no results, no media) |
| `docs/` | Design notes and research |

## Develop

```sh
bun run typecheck
bun test tests                     # no network, no paid calls
bun run setup                      # .venv + models + font check (bun install runs it too)
bun run build:sandbox              # Remotion sandbox Docker image (optional; minutes)
```

## Environment

| Variable | Use |
|---|---|
| `OPENROUTER_API_KEY` | Optional, recommended: footage labels at `open` (Gemini, best on video), CLI planning stages, cloud jobs; paid |
| `VOXTALE_EDITOR_VISION` | Who labels footage: `openrouter` (default with a key) or `harness` (default without: the agent labels via `label_footage` / `save_labels`, no server model call) |
| `VIDEO_INDEX_MODEL` | OpenRouter vision model for labels; default `google/gemini-3.8-flash` |
| `ASSEMBLYAI_API_KEY`, `ASSEMBLYAI_REGION` | Transcription with AssemblyAI: set, it is the engine; paid |
| `VOXTALE_EDITOR_TRANSCRIBE` | Transcription engine: `auto` (default; AssemblyAI when `ASSEMBLYAI_API_KEY` is set, else local Parakeet), `local`, `assemblyai` (paid) |
| `VOXTALE_EDITOR_ASR` | `cpu` makes a Mac use the ONNX model instead of MLX |
| `VOXTALE_EDITOR_ENCODER` | Video encoder: `auto` (default; VideoToolbox, NVENC, QSV, AMF or MF after a test encode, else libx264), `software`, or an ffmpeg encoder name |
| `VOXTALE_EDITOR_VERSION_IDLE` | Seconds of quiet after which the next change keeps a version first (default 600) |
| `VOXTALE_YTDLP` | yt-dlp binary for `download` and `live_scan` URLs (default `yt-dlp` on the PATH) |
| `VOXTALE_EDITOR_PORT`, `VOXTALE_EDITOR_TOKEN`, `VOXTALE_EDITOR_TRANSPORT` | HTTP port (7820), bearer token, `http`/`stdio` |
| `VOXTALE_GRAPHICS_RENDERER` | Graphics engine: `remotion` (default) or `hyperframes` |
| `VOXTALE_GRAPHICS` | `off` turns graphics off |
| `VOXTALE_STYLES` | Style folders (default `~/.voxtale-editor/styles`) |
| `VOXTALE_EDITOR_FFMPEG`, `VOXTALE_EDITOR_FFPROBE` | ffmpeg paths (old `SUPERTALE_*` names still work) |
| `VOXTALE_EDITOR_PYTHON`, `VOXTALE_EDITOR_UV` | Python interpreter (default the repo's `.venv`) / uv binary |
| `VOXTALE_EDITOR_PROMPTS` | Prompt version override, `id=N,...` (internal experiments) |

## History

Moved out of the VoxTale monorepo (`super-tale`) on 2026-11-26 from commit
`a0792c81`. Code comments citing `bd super-tale-…` refer to issues in that
repo.
