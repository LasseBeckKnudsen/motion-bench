// Opens the engine's editor as the Motion Bench app: its own window title, only the Generate and Edit tabs.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { enginePath } from './config.ts';

export const APP_TITLE = 'Motion Bench';

export async function launchApp(workspace: string): Promise<number | undefined> {
  const editor = join(enginePath(), 'editor');
  if (!existsSync(join(editor, 'out', 'main', 'index.cjs'))) {
    const built = spawnSync(process.execPath, [join(editor, 'scripts', 'build.mjs')], { cwd: editor, stdio: 'inherit' });
    if (built.status !== 0) throw new Error('building the editor failed');
  }
  const devApp = (await import(pathToFileURL(join(editor, 'scripts', 'devApp.mjs')).href)) as { electronBinary: () => string };
  const child = spawn(devApp.electronBinary(), [editor, '--project', workspace, '--app', APP_TITLE], {
    cwd: editor,
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
  return child.pid;
}
