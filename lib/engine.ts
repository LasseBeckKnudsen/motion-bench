// Runs the engine's CLI with --json, the one contract between Motion Bench and the engine.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { enginePath } from './config.ts';

export interface RunOptions {
  cwd?: string;
  /** Lines the engine logs on stderr while it runs. */
  onLog?: (line: string) => void;
}

export function gameengineBin(engine = enginePath()): string {
  return join(engine, 'tools', 'cli', 'bin', 'gameengine.mjs');
}

/** `gameengine <argv> --json`, parsed; rejects with the engine's error when it answers ok: false. */
export function gameengine<T = Record<string, unknown>>(argv: string[], o: RunOptions = {}): Promise<T> {
  return new Promise((done, fail) => {
    const p = spawn(process.execPath, [gameengineBin(), ...argv, '--json'], { cwd: o.cwd, windowsHide: true });
    let out = '';
    let err = '';
    p.stdout.on('data', (b: Buffer) => (out += b));
    p.stderr.on('data', (b: Buffer) => {
      err += b;
      if (o.onLog) for (const line of String(b).split('\n')) if (line.trim()) o.onLog(line);
    });
    p.on('error', fail);
    p.on('close', (code) => {
      let r: unknown;
      try {
        r = JSON.parse(out);
      } catch {
        return fail(new Error(`gameengine ${argv.slice(0, 2).join(' ')} exited ${code}: ${(err || out).trim().slice(-800)}`));
      }
      const v = r as { ok?: boolean; error?: string; errors?: { message: string }[] };
      if (v.ok === false) return fail(new Error(v.error ?? v.errors?.map((e) => e.message).join('; ') ?? 'failed'));
      done(r as T);
    });
  });
}

/** A project tool (`gameengine tool <name>`) in the workspace. */
export function tool<T = Record<string, unknown>>(workspace: string, name: string, params: Record<string, unknown>, o: RunOptions = {}): Promise<T> {
  return gameengine<{ result: T }>(['tool', name, '--project', workspace, '--params', JSON.stringify(params)], { ...o, cwd: workspace }).then((r) => {
    const v = r.result as T & { ok?: boolean; error?: string };
    if (v && typeof v === 'object' && v.ok === false) throw new Error(v.error ?? JSON.stringify(v));
    return v;
  });
}
