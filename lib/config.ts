// Where the engine checkout and the workspace project are: env first, then the saved config.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Config {
  engine?: string;
  workspace?: string;
}

export const CONFIG_FILE = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'motion-bench', 'config.json');
export const DEFAULT_WORKSPACE = join(homedir(), 'motion-bench-workspace');
/** This package's own folder (the repo root). */
export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function readConfig(): Config {
  return existsSync(CONFIG_FILE) ? (JSON.parse(readFileSync(CONFIG_FILE, 'utf8')) as Config) : {};
}

export function writeConfig(c: Config): void {
  mkdirSync(dirname(CONFIG_FILE), { recursive: true });
  writeFileSync(CONFIG_FILE, `${JSON.stringify(c, null, 2)}\n`);
}

export function enginePath(): string {
  const p = process.env.MBENCH_ENGINE ?? readConfig().engine;
  if (!p) throw new Error(`No engine checkout set: run \`mbench init --engine <game-engine checkout>\` or set MBENCH_ENGINE (config: ${CONFIG_FILE})`);
  if (!existsSync(join(p, 'tools', 'cli', 'bin', 'gameengine.mjs'))) throw new Error(`${p} is not a game-engine checkout (no tools/cli/bin/gameengine.mjs)`);
  return resolve(p);
}

export function workspacePath(): string {
  return resolve(process.env.MBENCH_WORKSPACE ?? readConfig().workspace ?? DEFAULT_WORKSPACE);
}
