# Motion Bench

Humanoid animation from video: film a person, get a keyed clip on a rigged model, checked and fixed
automatically, compared frame by frame with the video, and touched up by hand. Three ways in:

- **The app** (`mbench ui`): the engine's editor started as a focused app (`--app`), with three tabs:
  Generate (a chat with Claude or Codex on the left, where models, captures, checks, fixes and saving
  happen through widgets; Look on the right plays a clip beside its video, and Annotate sends marked
  frames to the chat), Edit (the Animation 3D panels) and Settings (connect
  Claude and Codex). Each chat message is one `claude -p` / `codex exec` turn in the workspace, wired
  to the Motion Bench MCP, whose `app_*` tools let the agent open clips in Edit and see the window.
- **`mbench`**, a CLI whose answers are JSON.
- **`mbench mcp`**, an MCP server for Claude Code or Codex: the animation tools only, plus the skills.

Motion Bench holds no animation algorithms. Video fitting (`packages/mocap`), check and fix
(`anim-library-check`/`-fix`), retargeting, rendering and key edits (`gameengine anim3d`) are the
engine's; this package calls them through the engine's CLI with `--json`, and keeps each clip's
source video so a clip can be compared with what was filmed.

## Set up

Needs Node 22.18+, ffmpeg on the PATH, and a game-engine checkout on branch
`claude/motion-bench-engine` (the Animation 3D panels as built-in panels, `api.modes`, the `--app`
shell, and the parked mocap package), with its host built (`cargo build -p gameengine-host --profile fast`)
and its editor built (`npm run build` in `editor/`). The first capture downloads Chromium and the
MediaPipe models.

```sh
node bin/mbench.ts init --engine <game-engine checkout>
node bin/mbench.ts ui
```

`init` creates the workspace (`~/motion-bench-workspace`; `--workspace` to choose), switches on the
`mocap` and `anim-library` packages (the latter for its check and fix; its library tools are not
offered), adds the built-in humanoid as a model and links this folder in as a package, so edits here
are live.

Agents: `claude mcp add motion-bench -- node <this folder>/bin/mbench.ts mcp`, or for Codex an
`[mcp_servers.motion-bench]` entry with the same command in `~/.codex/config.toml`.

## Layout

- `bin/mbench.ts`: the CLI. `lib/`: config, engine runner, workspace, models, skills, MCP front.
- `tools/`: the workspace's `mbench-*` tools. `editor/`: the two modes and the Generate panel.
- `skills/motion-bench/`: the agent skill.
- `installer/`: the macOS and Windows installers.

Nothing in this repository is art: models, videos and clips stay in the workspace.

## Standard characters

`characters/standard-female.glb` and `characters/standard-male.glb` are generic, rigged humans
(about 12k triangles each, A-pose, the engine's 21 humanoid joints) that every workspace gets, so a
capture works before anyone brings their own model. They were generated as images and 3D models,
then rigged with `characters/rig.py`:

    blender -b --python characters/rig.py -- in.glb out.glb
