// The workspace: a bare folder the engine reads as a project, holding only models, videos, clips and pictures.
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BUILTIN_HUMANOID, STANDARD_CHARACTERS, copyModel } from './models.ts';
import { PACKAGE_ROOT } from './config.ts';
import { gameengine } from './engine.ts';

export async function initWorkspace(dir: string, log: (s: string) => void): Promise<void> {
  mkdirSync(join(dir, 'node_modules'), { recursive: true });
  if (!existsSync(join(dir, 'project.gameengine.json'))) {
    log(`creating the workspace in ${dir}`);
    writeFileSync(join(dir, 'project.gameengine.json'), `${JSON.stringify({ $schemaVersion: 2, name: 'Motion Bench', packages: ['mocap', 'anim-library'] }, null, 2)}\n`);
    writeFileSync(
      join(dir, 'package.json'),
      `${JSON.stringify({ name: 'motion-bench-workspace', private: true, type: 'module', dependencies: { 'motion-bench': `file:${PACKAGE_ROOT}` } }, null, 2)}\n`,
    );
  }
  const link = join(dir, 'node_modules', 'motion-bench');
  if (!existsSync(link)) symlinkSync(PACKAGE_ROOT, link, 'junction');
  // Clips name their rig by id: inferring it again would give it a new one and orphan them, so only missing rigs are made.
  if (!existsSync(join(dir, BUILTIN_HUMANOID.rig))) {
    mkdirSync(dirname(join(dir, BUILTIN_HUMANOID.rig)), { recursive: true });
    await gameengine(['anim3d', 'rig', 'infer', BUILTIN_HUMANOID.model, '--out', BUILTIN_HUMANOID.rig, '--force', '--project', dir], { cwd: dir });
  }
  for (const c of STANDARD_CHARACTERS) {
    const rig = `assets/models/${c.name}/${c.name}.rig3d.json`;
    if (existsSync(join(dir, rig))) continue;
    log(`adding the ${c.label.toLowerCase()} character`);
    const model = copyModel(dir, join(PACKAGE_ROOT, 'characters', c.file));
    await gameengine(['anim3d', 'rig', 'infer', model, '--out', rig, '--force', '--project', dir], { cwd: dir });
  }
}
