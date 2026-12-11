// Saving a clip you like into a game: the clip, its rig and the model's folder, each with its .gmeta, so the
// clip's rig GUID and the rig's model still resolve in the game project.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { defineTool } from '@gameengine/tools';

const guidOf = (gmeta: string) => /guid\s*=\s*"([^"]+)"/.exec(readFileSync(gmeta, 'utf8'))?.[1];

function* files(dir: string): Generator<string> {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* files(p);
    else yield p;
  }
}

/** The workspace file a GUID names, found by its .gmeta. */
function byGuid(project: string, guid: string): string | null {
  for (const f of files(join(project, 'assets'))) if (f.endsWith('.gmeta') && guidOf(f) === guid) return f.slice(0, -'.gmeta'.length);
  return null;
}

export const save = defineTool({
  name: 'mbench-save',
  description:
    "Saves a clip into a game project (a folder with project.gameengine.json: into its assets/) or any folder (as assets/…): the .anim3d.json, its rig and the model's folder, each with its .gmeta, so the game opens it as it is here. Leaves the capture's source sidecar behind. A file the game already has under another GUID is not overwritten: it is reported.",
  params: {
    clip: { type: 'string', description: 'The *.anim3d.json, relative to the workspace' },
    to: { type: 'string', description: 'A game project folder, or any folder, absolute' },
  },
  required: ['clip', 'to'],
  async run(a, ctx) {
    const game = existsSync(join(a.to, 'project.gameengine.json'));
    const clip = JSON.parse(readFileSync(join(ctx.project, a.clip), 'utf8')) as { rig?: { guid?: string } };
    const rig = clip.rig?.guid ? byGuid(ctx.project, clip.rig.guid) : null;
    if (!rig) return { ok: false, error: `${a.clip}: its rig (${clip.rig?.guid ?? 'none'}) is not in the workspace` };
    // The model's folder holds the model, its textures and the rig; a built-in model's folder holds only the rig.
    const sources = [join(ctx.project, a.clip), ...[...files(dirname(rig))].filter((f) => !f.endsWith('.gmeta'))];
    const copied: string[] = [];
    const conflicts: string[] = [];
    for (const src of sources) {
      const rel = relative(ctx.project, src);
      const dst = join(a.to, rel);
      const meta = `${src}.gmeta`;
      if (existsSync(`${dst}.gmeta`) && existsSync(meta) && guidOf(`${dst}.gmeta`) !== guidOf(meta)) {
        conflicts.push(`${rel} is already there under another GUID: delete it there or rename the clip first`);
        continue;
      }
      mkdirSync(dirname(dst), { recursive: true });
      cpSync(src, dst);
      if (existsSync(meta)) cpSync(meta, `${dst}.gmeta`);
      copied.push(rel);
    }
    return { ok: conflicts.length === 0, to: a.to, game, copied, conflicts, use: game ? `${a.clip} is in the game; reference it by its path or GUID` : undefined };
  },
});
