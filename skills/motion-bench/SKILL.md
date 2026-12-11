---
name: motion-bench
description: Motion Bench — humanoid animation from video. mbench-capture (MediaPipe to a keyed clip, then check and fix), mbench-compare (video frames beside engine renders), mbench-preview, anim-library-check/fix and anim3d edits in a workspace. Use when turning a filmed performance into a clip, or checking, fixing or hand-editing a captured clip.
---

# Motion Bench

Motion Bench turns a video of one person into a keyed humanoid clip (`*.anim3d.json`) and makes it
right: an automatic check-and-fix loop, then judging by eye against the video, then hand edits. Paths
are relative to the workspace. A person sees the same files in the app: **Generate** (model,
capture, check, fix, compare) and **Edit** (joints, engine view, channels, dopesheet, graph).

## Where things are

- Models: `builtin:humanoid` (22 joints with feet, toes and hands) is always there, with its rig in
  `assets/models/humanoid/`. Others: `mbench-model-add` (`file`: absolute path) copies a rigged
  humanoid into `assets/models/<name>/` and infers its rig. `mbench-models` lists models and clips.
- Clips: `assets/anim/<model>/<video name>.anim3d.json`, with `<clip>.source.json` naming the video
  (`videos/…`) and the video frame that is clip frame 0.
- Pictures: `previews/`. The MCP answers of `mbench-compare` and `mbench-preview` carry the images.

## The loop: do every step, every clip

1. **Capture:** `mbench-capture` with `video` and `model` (`root: inPlace` for moves on the spot,
   `loop` for cycles). It runs MediaPipe, fits, plants feet, retargets, then checks and fixes. Read
   `check` in the answer: `clean`, and per problem its `frames`, `worst` and `fix`.
2. **Compare with the video:** `mbench-compare` with the view the camera saw (`three-quarter`,
   `side` or `front`; add a second view to see depth). Without `frames` it spreads 6 over the clip;
   pass the frames the check named to look at the problems. For each pair, judge:
   - pose: the same limbs bent the same way, the torso leaning the same amount;
   - feet: on the floor when the video's feet are, not floating or sinking; no sliding;
   - hands: wrists not snapped back, hands not inside the body;
   - timing: the clip at frame f is the moment the video shows at frame f.
   Depth (towards the camera) is the least reliable axis: compare a side view where it matters.
3. **Watch the motion:** `mbench-preview` with `gif: true`: pops, jitter and foot slide only show moving.
4. **Fix:** `anim-library-fix` for what the check found (arms out of the body, legs apart, heels
   down, feet grounded), then `anim-library-check` again. What it cannot fix (a knee or elbow
   flipping, a joint popping for a frame, a wrong pose the check does not measure) you fix with
   keys: `anim3d_pose`, `anim3d_key`, `anim3d_curve`, `anim3d_planted` and `anim3d_foot_lock`
   (skill `animation-3d-agent`). Then compare and preview again, at the frames you changed.
5. **Report:** say what the check says, what you saw in the comparison and what you changed, by
   frame. Never call a clip done while `issues` lists anything or a compared frame disagrees with the
   video; name the frames and why instead.
6. **Save:** when the person likes a clip, `mbench-save` copies it with its rig and model folder
   (each with its `.gmeta`, so GUIDs still resolve) into the game project they name, under `assets/`.
   It leaves `*.source.json` behind and never overwrites a file the game has under another GUID.

Filming advice for people (skill `mocap` has more): one person, whole body in frame the whole time,
still camera at about hip height, three-quarter or side view, 2–20 seconds, plain background.

Videos and models people bring may be real people or a game's art: they stay in the workspace, never
in a repository.
