// Models and their clips in the workspace: assets/models/<name>/<file> and assets/anim/<name>/*.anim3d.json.
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';

export const MODEL_EXT = ['.glb', '.gltf', '.fbx'];

export interface ModelInfo {
  name: string;
  /** Relative to the workspace. */
  model: string;
  rig: string | null;
  clips: string[];
}

const posix = (p: string) => p.split('\\').join('/');
const stem = (f: string) => basename(f, extname(f));

function filesUnder(dir: string, keep: (f: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((f) => join(dir, f))
    .filter((f) => statSync(f).isFile() && keep(f))
    .sort();
}

/** The engine's own 22-joint humanoid: a model every workspace has, with feet, toes and hands for capture. */
export const BUILTIN_HUMANOID = { name: 'humanoid', model: 'builtin:humanoid', rig: 'assets/models/humanoid/humanoid.rig3d.json' };

/** Generic, rigged human characters every workspace gets, to capture onto when people bring no model of their own. */
export const STANDARD_CHARACTERS = [
  { name: 'standard-female', label: 'Standard female', file: 'standard-female.glb' },
  { name: 'standard-male', label: 'Standard male', file: 'standard-male.glb' },
];

export function listModels(project: string): ModelInfo[] {
  const builtin: ModelInfo[] = existsSync(join(project, BUILTIN_HUMANOID.rig))
    ? [
        {
          name: 'Built-in humanoid',
          model: BUILTIN_HUMANOID.model,
          rig: BUILTIN_HUMANOID.rig,
          clips: filesUnder(join(project, 'assets', 'anim', BUILTIN_HUMANOID.name), (c) => c.endsWith('.anim3d.json')).map((c) => posix(relative(project, c))),
        },
      ]
    : [];
  const found = filesUnder(join(project, 'assets', 'models'), (f) => MODEL_EXT.includes(extname(f).toLowerCase())).map((f) => {
    const name = stem(f);
    const rig = f.replace(/\.[^.]+$/, '.rig3d.json');
    return {
      name: STANDARD_CHARACTERS.find((c) => c.name === name)?.label ?? name,
      model: posix(relative(project, f)),
      rig: existsSync(rig) ? posix(relative(project, rig)) : null,
      clips: filesUnder(join(project, 'assets', 'anim', name), (c) => c.endsWith('.anim3d.json')).map((c) => posix(relative(project, c))),
    };
  });
  const standard = (m: ModelInfo) => STANDARD_CHARACTERS.some((c) => m.model.includes(`/${c.name}/`));
  // The standard characters first, then the person's own, then the engine's blocky built-in one.
  return [...found.filter(standard), ...found.filter((m) => !standard(m)), ...builtin];
}

/** Copies a model into the workspace (a .gltf with its whole folder, for its buffers and textures); returns its project path. */
export function copyModel(project: string, file: string): string {
  const ext = extname(file).toLowerCase();
  if (!MODEL_EXT.includes(ext)) throw new Error(`${basename(file)}: a model is .glb, .gltf or .fbx`);
  if (!existsSync(file)) throw new Error(`${file} does not exist`);
  const dir = join(project, 'assets', 'models', stem(file));
  mkdirSync(dir, { recursive: true });
  if (ext === '.gltf') cpSync(dirname(file), dir, { recursive: true });
  else cpSync(file, join(dir, basename(file)));
  return posix(relative(project, join(dir, basename(file))));
}

/** A clip's file name without `.anim3d.json`, safe as a preview name. */
export const clipStem = (clip: string) => basename(clip).replace(/\.anim3d\.json$/, '');
