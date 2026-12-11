// The skills an agent needs here: Motion Bench's own, mocap's and the engine's keyed-animation skill.
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { PACKAGE_ROOT, enginePath } from './config.ts';

export interface SkillFile {
  name: string;
  description: string;
  file: string;
}

function sources(workspace: string): { name: string; file: string }[] {
  const engine = enginePath();
  return [
    { name: 'motion-bench', file: join(PACKAGE_ROOT, 'skills', 'motion-bench', 'SKILL.md') },
    { name: 'mocap', file: join(engine, 'packages', 'mocap', 'skills', 'mocap', 'SKILL.md') },
    { name: 'animation-3d-agent', file: join(engine, 'templates', '_shared', '.claude', 'skills', 'animation-3d-agent', 'SKILL.md') },
  ];
}

export function listSkills(workspace: string): SkillFile[] {
  return sources(workspace)
    .filter((s) => existsSync(s.file))
    .map((s) => ({ ...s, description: /^description:\s*(.+)$/m.exec(readFileSync(s.file, 'utf8'))?.[1] ?? '' }));
}

export function readSkill(workspace: string, name: string): string {
  const s = listSkills(workspace).find((k) => k.name === name);
  if (!s) throw new Error(`no skill '${name}'; there are ${listSkills(workspace).map((k) => k.name).join(', ')}`);
  return readFileSync(s.file, 'utf8');
}

/** Copies each skill's folder into the agent's own skills folder, so it loads without the MCP server. */
export function installSkills(workspace: string, agent: 'claude' | 'codex'): { ok: true; installed: string[] } {
  const root = join(homedir(), agent === 'claude' ? '.claude' : '.codex', 'skills');
  const installed = listSkills(workspace).map((s) => {
    const to = join(root, s.name);
    mkdirSync(to, { recursive: true });
    cpSync(dirname(s.file), to, { recursive: true });
    return to;
  });
  return { ok: true, installed };
}
