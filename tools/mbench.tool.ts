// Motion Bench's tools: models in, video to clip with the check-and-fix loop, and pictures to judge it by.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, extname, isAbsolute, join } from 'node:path';
import { defineTool } from '@gameengine/tools';
import { BUILTIN_HUMANOID, clipStem, copyModel, listModels } from '../lib/models.ts';
import { readSource, sourceFile, spreadFrames, type ClipSource, type Picture } from '../lib/capture.ts';

const PREVIEWS = 'previews';
/** The rate mocap reads video at, which is also the clip's rate. */
const VIDEO_FPS = 30;

interface Issue {
  kind: string;
  frames: [number, number];
  worst: number;
  fix: string;
}
interface Check {
  clean: boolean;
  issues: Issue[];
}

const abs = (project: string, p: string) => (isAbsolute(p) ? p : join(project, p));

export const models = defineTool({
  name: 'mbench-models',
  description: 'Lists the models in the Motion Bench workspace with their rig profile and their clips (assets/anim/<model>/*.anim3d.json).',
  params: {},
  async run(_a, ctx) {
    return { ok: true, models: listModels(ctx.project) };
  },
});

export const modelAdd = defineTool({
  name: 'mbench-model-add',
  description:
    'Copies a rigged humanoid model (.glb, .gltf with its folder, or .fbx) from anywhere on disk into the workspace (assets/models/<name>/) and infers its rig profile (anim3d rig infer), so videos can be captured onto it.',
  params: {
    file: { type: 'string', description: 'The model file, an absolute path' },
  },
  required: ['file'],
  async run(a, ctx) {
    const model = copyModel(ctx.project, abs(ctx.project, a.file));
    const rig = model.replace(/\.[^.]+$/, '.rig3d.json');
    const inferred = await ctx.cli<{ rig: { joints: Record<string, unknown> } }>(['anim3d', 'rig', 'infer', model, '--out', rig, '--force']);
    return { ok: true, model, rig, joints: Object.keys(inferred.rig.joints) };
  },
});

export const capture = defineTool({
  name: 'mbench-capture',
  description:
    'Turns a video of one person into a keyed clip on a workspace model (mocap-video: MediaPipe, body fit, smoothing, foot planting, retarget, finger curl), keeps the video beside the clip for mbench-compare, then runs the check-and-fix loop on the result (anim-library-check, anim-library-fix while it helps, check again). Answers the capture report and the final `check`.',
  params: {
    video: { type: 'string', description: 'The video (mp4, mov, webm…), absolute or relative to the workspace' },
    model: { type: 'string', description: 'The workspace model, e.g. assets/models/hero/hero.glb' },
    out: { type: 'string', description: 'The clip to write (default assets/anim/<model>/<video name>.anim3d.json)' },
    root: { type: 'string', enum: ['travel', 'inPlace'], description: 'travel (default) keeps the filmed movement; inPlace keeps only up and down' },
    loop: { type: 'boolean', description: 'Mark the clip as a loop' },
    quality: { type: 'string', enum: ['lite', 'full', 'heavy'], description: 'Pose model (default full)' },
    cameraPitch: { type: 'number', description: 'Degrees the camera looks down at the person (default: measured where the person stands still)' },
  },
  required: ['video', 'model'],
  timeoutMs: 1_200_000,
  async run(a, ctx) {
    const from = abs(ctx.project, a.video);
    if (!existsSync(from)) throw new Error(`${from} does not exist`);
    mkdirSync(join(ctx.project, 'videos'), { recursive: true });
    const video = `videos/${basename(from)}`;
    if (abs(ctx.project, video) !== from) copyFileSync(from, join(ctx.project, video));
    const builtin = a.model === BUILTIN_HUMANOID.model;
    const out = a.out ?? (builtin ? `assets/anim/${BUILTIN_HUMANOID.name}/${basename(from, extname(from))}.anim3d.json` : undefined);
    const params = Object.fromEntries(Object.entries({ ...a, video, out, ...(builtin ? { rig: BUILTIN_HUMANOID.rig } : {}) }).filter(([, v]) => v !== undefined));
    const once = () =>
      ctx.cli<{ result: { ok?: boolean; out?: string; trimmed?: { from: number }; errors?: { message: string }[]; detector?: { delegate: string; fallback?: { code: string; message: string; fix: string } } } }>(['tool', 'mocap-video', '--params', JSON.stringify(params)]);
    let captured = (await once()).result;
    // The prototype imports a rig it has just written; on a cold asset index the first import can miss its GUID.
    if (!captured.ok && captured.errors?.some((e) => e.message.includes('anim3d import'))) captured = (await once()).result;
    if (!captured.ok || !captured.out) return { ok: false, errors: captured.errors ?? [{ message: 'mocap-video wrote no clip' }], captured };
    const source: ClipSource = { video, firstFrame: captured.trimmed?.from ?? 0, fps: VIDEO_FPS };
    writeFileSync(join(ctx.project, sourceFile(captured.out)), `${JSON.stringify(source, null, 2)}\n`);
    const check = await checkAndFix(ctx, captured.out);
    return {
      ok: true,
      clip: captured.out,
      source,
      check,
      // Tell the person when detection could not use the GPU: the clip is the same, the capture was slower.
      ...(captured.detector?.fallback ? { warnings: [captured.detector.fallback] } : {}),
      detectedOn: captured.detector?.delegate,
      captured,
      next: `Look before you call it done: mbench-compare (video beside the clip) and mbench-preview with gif, at the frames check names.`,
    };
  },
});

async function checkAndFix(ctx: { cli<T>(argv: string[]): Promise<T> }, clip: string) {
  const check = (await ctx.cli<{ result: Check }>(['tool', 'anim-library-check', '--clip', clip])).result;
  if (check.clean) return { clean: true, issues: [], fixed: false };
  await ctx.cli(['tool', 'anim-library-fix', '--clip', clip]);
  const after = (await ctx.cli<{ result: Check }>(['tool', 'anim-library-check', '--clip', clip])).result;
  return { clean: after.clean, issues: after.issues, fixed: true, before: check.issues };
}

export const compare = defineTool({
  name: 'mbench-compare',
  description:
    'Puts the filmed video beside the captured clip: for each chosen clip frame, the video frame it came from and the engine render of the clip at that frame (views of your choice), as image pairs in previews/compare/. Use it to judge a capture against the performance: pose, feet, hands, lean, timing.',
  params: {
    clip: { type: 'string', description: 'A clip made by mbench-capture, relative to the workspace' },
    frames: { type: 'string', description: 'Clip frames, e.g. 0,12,30 (default: 6 spread over the clip, or the frames a check names)' },
    views: { type: 'string', description: 'Render views beside each video frame: front, side, back, three-quarter, top (default front)' },
  },
  required: ['clip'],
  timeoutMs: 300_000,
  async run(a, ctx) {
    const source = readSource(ctx.project, a.clip);
    if (!source) throw new Error(`${a.clip} has no source video (${sourceFile(a.clip)}): only clips made with mbench-capture can be compared`);
    const info = await ctx.cli<{ length: number }>(['anim3d', 'info', a.clip]);
    const frames = a.frames ? a.frames.split(',').map(Number) : spreadFrames(info.length, 6);
    const stem = clipStem(a.clip);
    const dir = join(ctx.project, PREVIEWS, 'compare', stem);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const views = a.views ?? 'front';
    const rendered = await ctx.cli<{ rawFrames: string[] }>([
      'anim3d',
      'preview',
      a.clip,
      '--frames',
      frames.join(','),
      '--views',
      views,
      '--size',
      '384',
      '--out',
      join(PREVIEWS, 'compare', `${stem}.png`),
      '--frames-out',
      join(PREVIEWS, 'compare', stem),
    ]);
    const images: Picture[] = [];
    for (const f of frames) {
      const seconds = (source.firstFrame + f) / source.fps;
      const still = `${PREVIEWS}/compare/${stem}/video-${String(f).padStart(4, '0')}.png`;
      const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', seconds.toFixed(3), '-i', join(ctx.project, source.video), '-frames:v', '1', '-vf', "scale=-2:'min(384,ih)'", join(ctx.project, still)], {
        encoding: 'utf8',
        windowsHide: true,
      });
      if (r.status !== 0) throw new Error(`ffmpeg could not read ${source.video} at ${seconds.toFixed(2)} s: ${r.stderr || r.error?.message}`);
      images.push({ label: `frame ${f}: video`, image: still });
      for (const raw of rendered.rawFrames.filter((p) => basename(p).startsWith(`f${String(f).padStart(4, '0')}-`)))
        images.push({ label: `frame ${f}: clip ${basename(raw, extname(raw)).split('-').slice(1).join('-')}`, image: `${PREVIEWS}/compare/${stem}/${basename(raw)}` });
    }
    return { ok: true, clip: a.clip, frames, video: source.video, images };
  },
});

export const preview = defineTool({
  name: 'mbench-preview',
  description:
    'Renders a clip on its model through the engine as a contact sheet PNG (or an animated GIF) in previews/, optionally beside a second clip with the same camera (compare, e.g. before and after a fix).',
  params: {
    clip: { type: 'string', description: 'The *.anim3d.json, relative to the workspace' },
    compare: { type: 'string', description: 'A second clip to draw beside it' },
    views: { type: 'string', description: 'front, side, back, three-quarter, top (default front,side)' },
    frames: { type: 'string', description: 'Frames to draw, e.g. 0,10,20, or all (default spread over the clip)' },
    gif: { type: 'boolean', description: 'An animated GIF of every frame instead of a sheet' },
  },
  required: ['clip'],
  timeoutMs: 300_000,
  async run(a, ctx) {
    mkdirSync(join(ctx.project, PREVIEWS), { recursive: true });
    const out = `${PREVIEWS}/${clipStem(a.clip)}${a.compare ? '-compare' : ''}.${a.gif ? 'gif' : 'png'}`;
    const extra = [
      '--views',
      a.views ?? 'front,side',
      ...(a.frames ? ['--frames', a.frames] : a.gif ? ['--frames', 'all'] : []),
      ...(a.gif ? ['--gif'] : []),
      ...(a.compare ? ['--compare', a.compare] : []),
    ];
    await ctx.cli(['anim3d', 'preview', a.clip, '--out', out, ...extra]);
    const images: Picture[] = [{ label: `${clipStem(a.clip)}${a.compare ? ` beside ${clipStem(a.compare)}` : ''}`, image: out }];
    return { ok: true, image: out, images };
  },
});

export const source = defineTool({
  name: 'mbench-source',
  description: 'The video a captured clip came from, and which video frame its frame 0 is.',
  params: { clip: { type: 'string', description: 'The clip, relative to the workspace' } },
  required: ['clip'],
  async run(a, ctx) {
    const s = readSource(ctx.project, a.clip);
    return s ? { ok: true, ...s, videoFile: join(ctx.project, s.video) } : { ok: false, error: `${a.clip} was not made by mbench-capture` };
  },
});

