// The Look player's pictures: every frame of a clip rendered by the engine, beside the video frame it came from.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defineTool } from '@gameengine/tools';
import { readSource } from '../lib/capture.ts';
import { clipStem } from '../lib/models.ts';

const SIZE = 384;
const pad = (n: number) => String(n).padStart(4, '0');

function ffmpeg(args: string[]): void {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`ffmpeg: ${(r.stderr || r.error?.message || 'failed').trim()}`);
}

export const frames = defineTool({
  name: 'mbench-frames',
  description:
    "Renders every frame of a clip in one view (previews/frames/<clip>/<view>/) and, for a captured clip, the video frame each came from, for the player in Look. Reuses the renders while the clip is unchanged.",
  params: {
    clip: { type: 'string', description: 'The *.anim3d.json, relative to the workspace' },
    view: { type: 'string', enum: ['front', 'side', 'back', 'three-quarter', 'top'], description: 'Camera (default three-quarter)' },
  },
  required: ['clip'],
  timeoutMs: 300_000,
  async run(a, ctx) {
    const view = a.view ?? 'three-quarter';
    const stem = clipStem(a.clip);
    const base = `previews/frames/${stem}`;
    const renders = `${base}/${view}`;
    const dir = join(ctx.project, renders);
    const changed = statSync(join(ctx.project, a.clip)).mtimeMs;
    const fresh = (d: string) => existsSync(d) && statSync(d).mtimeMs > changed && readdirSync(d).length > 0;
    if (!fresh(dir)) {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      await ctx.cli(['anim3d', 'preview', a.clip, '--frames', 'all', '--views', view, '--size', String(SIZE), '--out', `${renders}/sheet.png`, '--frames-out', renders]);
    }
    const clip = readdirSync(dir)
      .filter((f) => /^f\d{4}-/.test(f))
      .sort()
      .map((f) => `${renders}/${f}`);

    const source = readSource(ctx.project, a.clip);
    let video: string[] | null = null;
    if (source) {
      const vdir = join(ctx.project, base, 'video');
      if (!fresh(vdir)) {
        rmSync(vdir, { recursive: true, force: true });
        mkdirSync(vdir, { recursive: true });
        ffmpeg([
          '-ss',
          (source.firstFrame / source.fps).toFixed(3),
          '-i',
          join(ctx.project, source.video),
          '-frames:v',
          String(clip.length),
          '-vf',
          `fps=${source.fps},scale=-2:'min(${SIZE},ih)'`,
          '-start_number',
          '0',
          join(vdir, 'v%04d.png'),
        ]);
      }
      video = clip.map((_, i) => `${base}/video/v${pad(i)}.png`).filter((p) => existsSync(join(ctx.project, p)));
    }
    return { ok: true, clip: a.clip, view, fps: source?.fps ?? 30, frames: clip.length, renders: clip, video };
  },
});

export const framePair = defineTool({
  name: 'mbench-frame-pair',
  description: 'One picture of a player frame: the video frame and the clip render side by side (or the render alone), under previews/frames/<clip>/pairs/, to annotate.',
  params: {
    render: { type: 'string', description: 'The clip render, a workspace path' },
    video: { type: 'string', description: 'The video frame beside it, a workspace path' },
  },
  required: ['render'],
  async run(a, ctx) {
    if (!a.video) return { ok: true, image: a.render };
    const out = a.render.replace(/\/[^/]+\/(f\d{4})-[^/]+$/, '/pairs/$1.png');
    mkdirSync(join(ctx.project, out, '..'), { recursive: true });
    ffmpeg(['-i', join(ctx.project, a.video), '-i', join(ctx.project, a.render), '-filter_complex', `[0]scale=-2:${SIZE}[v];[1]scale=-2:${SIZE}[c];[v][c]hstack`, join(ctx.project, out)]);
    return { ok: true, image: out };
  },
});
