// Annotations from the Look grid: the picture with the person's marks on it, kept in the workspace so a chat turn can read it.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineTool } from '@gameengine/tools';

export const annotationSave = defineTool({
  name: 'mbench-annotation-save',
  description: 'Draws a transparent PNG of marks (a data URL, any size) over a workspace picture, saves it under previews/annotations/ and answers its path.',
  params: {
    base: { type: 'string', description: 'The picture marked up: a workspace path' },
    overlay: { type: 'string', description: 'The marks: data:image/png;base64,…, transparent where unmarked' },
  },
  required: ['base', 'overlay'],
  async run(a, ctx) {
    const m = /^data:image\/png;base64,(.+)$/.exec(a.overlay);
    if (!m) throw new Error('overlay is a PNG data URL');
    const dir = join(ctx.project, 'previews', 'annotations');
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const marks = join(dir, `${stamp}.marks.png`);
    writeFileSync(marks, Buffer.from(m[1], 'base64'));
    const out = `previews/annotations/${stamp}.png`;
    // The marks were drawn at the picture's shown size: scale them onto the picture's own.
    const r = spawnSync(
      'ffmpeg',
      ['-v', 'error', '-y', '-i', join(ctx.project, a.base), '-i', marks, '-filter_complex', '[1][0]scale2ref[m][b];[b][m]overlay', '-frames:v', '1', join(ctx.project, out)],
      { encoding: 'utf8' },
    );
    rmSync(marks, { force: true });
    if (r.status !== 0) throw new Error(`ffmpeg: ${(r.stderr || r.error?.message || 'failed').trim()}`);
    return { ok: true, image: out };
  },
});
