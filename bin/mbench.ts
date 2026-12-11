#!/usr/bin/env node
// mbench: Motion Bench from a shell. Every verb is an engine command or tool in the workspace.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CONFIG_FILE, readConfig, workspacePath, writeConfig } from '../lib/config.ts';
import { gameengine, tool } from '../lib/engine.ts';
import { launchApp } from '../lib/launch.ts';
import { initWorkspace } from '../lib/workspace.ts';
import { serveMcp } from '../lib/mcp.ts';
import { installSkills, listSkills, readSkill } from '../lib/skills.ts';

const USAGE = `mbench — humanoid animation from video, checked, fixed and compared with the video

  mbench init [--engine <game-engine checkout>] [--workspace <dir>]   set up (once)
  mbench videos                                                      open the workspace's videos folder
  mbench ui                                  open the app
  mbench models                              models in the workspace and their clips
  mbench model add <file.glb|gltf|fbx>       copy a rigged model in and infer its rig
  mbench capture <video> --model <model> [--root inPlace|travel] [--loop] [--quality lite|full|heavy]
                                             video to clip, then check and fix it
  mbench compare <clip> [--frames 0,12,30] [--views front,side]
                                             video frames beside renders of the clip
  mbench check <clip>  |  mbench fix <clip> [--out file]
  mbench preview <clip> [--gif] [--compare other] [--views front,side]
  mbench mcp                                 MCP server on stdio (Claude Code, Codex)
  mbench skills [list | show <name> | install --claude|--codex]

Answers are JSON. Workspace: ${workspacePath()}   Config: ${CONFIG_FILE}`;

const [verb, ...rest] = process.argv.slice(2);
const { values: o, positionals: args } = parseArgs({
  args: rest,
  allowPositionals: true,
  strict: false,
  options: {
    engine: { type: 'string' },
    workspace: { type: 'string' },
    loop: { type: 'boolean' },
    quality: { type: 'string' },
    frames: { type: 'string' },
    model: { type: 'string' },
    root: { type: 'string' },
    out: { type: 'string' },
    force: { type: 'boolean' },
    gif: { type: 'boolean' },
    compare: { type: 'string' },
    views: { type: 'string' },
    claude: { type: 'boolean' },
    codex: { type: 'boolean' },
  },
});
const ws = () => workspacePath();
const s = (k: string) => (typeof o[k] === 'string' ? (o[k] as string) : undefined);
const print = (v: unknown) => process.stdout.write(`${JSON.stringify(v, null, 2)}\n`);
const run = (name: string, params: Record<string, unknown>) =>
  tool(ws(), name, Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined)), { onLog: (l) => process.stderr.write(`${l}\n`) });
const need = (v: string | undefined, what: string) => {
  if (!v) throw new Error(`${what} is missing\n\n${USAGE}`);
  return v;
};

async function main(): Promise<void> {
  switch (verb) {
    case 'videos': {
      const dir = join(ws(), 'videos');
      mkdirSync(dir, { recursive: true });
      const opener = process.platform === 'win32' ? 'explorer' : process.platform === 'darwin' ? 'open' : 'xdg-open';
      spawn(opener, [dir], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      return print({ ok: true, folder: dir });
    }
    case 'init': {
      const c = readConfig();
      if (s('engine')) c.engine = resolve(s('engine')!);
      if (s('workspace')) c.workspace = resolve(s('workspace')!);
      writeConfig(c);
      await initWorkspace(ws(), (l) => process.stderr.write(`${l}\n`));
      return print({ ok: true, engine: c.engine, workspace: ws() });
    }
    case 'ui': {
      // Brings an older workspace up to date (the standard characters) before the app opens on it.
      await initWorkspace(ws(), (l) => process.stderr.write(`${l}\n`));
      const pid = await launchApp(ws());
      // The editor opens on the layout it had last; a fresh workspace starts on the Generate tab.
      for (let i = 0; i < 90; i++) {
        try {
          await gameengine(['editor', 'layout', 'motion-bench.generate', '--project', ws()], { cwd: ws() });
          return print({ ok: true, pid, workspace: ws() });
        } catch {
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
      throw new Error('Motion Bench did not open within 3 minutes');
    }
    case 'models':
      return print(await run('mbench-models', {}));
    case 'model':
      if (args[0] !== 'add') throw new Error(USAGE);
      return print(await run('mbench-model-add', { file: resolve(need(args[1], 'the model file')) }));
    case 'capture':
      return print(
        await run('mbench-capture', {
          video: resolve(need(args[0], 'the video')),
          model: need(s('model'), '--model'),
          root: s('root'),
          loop: o.loop as boolean | undefined,
          quality: s('quality'),
          out: s('out'),
        }),
      );
    case 'compare':
      return print(await run('mbench-compare', { clip: need(args[0], 'the clip'), frames: s('frames'), views: s('views') }));
    case 'check':
      return print(await run('anim-library-check', { clip: need(args[0], 'the clip') }));
    case 'fix':
      return print(await run('anim-library-fix', { clip: need(args[0], 'the clip'), out: s('out') }));
    case 'preview':
      return print(await run('mbench-preview', { clip: need(args[0], 'the clip'), gif: o.gif as boolean | undefined, compare: s('compare'), views: s('views'), frames: s('frames') }));
    case 'mcp':
      return serveMcp(ws());
    case 'skills': {
      if (args[0] === 'show') return void process.stdout.write(readSkill(ws(), need(args[1], 'the skill name')));
      if (args[0] === 'install') return print(installSkills(ws(), o.codex ? 'codex' : 'claude'));
      return print(listSkills(ws()).map(({ name, description }) => ({ name, description })));
    }
    default:
      process.stdout.write(`${USAGE}\n`);
      if (verb && verb !== 'help' && verb !== '--help') process.exitCode = 1;
  }
}

main().catch((e: Error) => {
  print({ ok: false, error: e.message });
  process.exitCode = 1;
});
