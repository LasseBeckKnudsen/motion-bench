// The person's Claude Code and Codex CLIs: where they are, whether they are signed in, and signing in or out.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type Provider = 'claude' | 'codex';

export interface AccountStatus {
  provider: Provider;
  installed: boolean;
  path?: string;
  version?: string;
  signedIn: boolean;
  /** How it is signed in, as the CLI says it (a subscription, an API key, ChatGPT). */
  method?: string;
  email?: string;
  install: string;
}

const INSTALL: Record<Provider, string> = {
  claude: 'curl -fsSL https://claude.ai/install.sh | bash',
  codex: 'npm install -g @openai/codex',
};

/** The env the CLIs run in: never the editor's own Electron-as-Node or nested-session markers. */
export function cliEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

/** The CLI on PATH, else as the person's login shell finds it (an app started from the Dock has a short PATH). */
export function findCli(name: Provider): string | undefined {
  for (const dir of (process.env.PATH ?? '').split(':')) if (dir && existsSync(join(dir, name))) return join(dir, name);
  const shell = process.env.SHELL ?? '/bin/zsh';
  const found = spawnSync(shell, ['-ilc', `command -v ${name}`], { encoding: 'utf8', timeout: 15000 }).stdout?.trim().split('\n').pop();
  return found && existsSync(found) ? found : undefined;
}

export function requireCli(name: Provider): string {
  const path = findCli(name);
  if (!path) throw new Error(`${name} is not installed: ${INSTALL[name]}`);
  return path;
}

const run = (bin: string, args: string[]) => spawnSync(bin, args, { encoding: 'utf8', env: cliEnv(), timeout: 20000 });

export function accountStatus(provider: Provider): AccountStatus {
  const path = findCli(provider);
  if (!path) return { provider, installed: false, signedIn: false, install: INSTALL[provider] };
  const version = run(path, ['--version']).stdout?.trim().split('\n')[0];
  if (provider === 'claude') {
    try {
      const s = JSON.parse(run(path, ['auth', 'status']).stdout) as { loggedIn?: boolean; authMethod?: string; email?: string };
      return { provider, installed: true, path, version, signedIn: !!s.loggedIn, method: s.authMethod, email: s.email, install: INSTALL[provider] };
    } catch {
      return { provider, installed: true, path, version, signedIn: false, install: INSTALL[provider] };
    }
  }
  const r = run(path, ['login', 'status']);
  const said = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  const signedIn = r.status === 0 && /logged in/i.test(said);
  return { provider, installed: true, path, version, signedIn, method: signedIn ? said.replace(/^logged in (using )?/i, '') : undefined, install: INSTALL[provider] };
}

/** Signs in through the CLI's own browser flow; `onLine` gets what it prints (the sign-in link among it). */
export function signIn(provider: Provider, onLine: (line: string) => void): Promise<void> {
  const bin = requireCli(provider);
  const args = provider === 'claude' ? ['auth', 'login'] : ['login'];
  return new Promise((done, fail) => {
    const child = spawn(bin, args, { env: cliEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const lines = (b: Buffer) => String(b).split('\n').map((l) => l.trim()).filter(Boolean).forEach(onLine);
    child.stdout.on('data', lines);
    child.stderr.on('data', lines);
    process.once('exit', () => child.kill());
    child.on('error', fail);
    child.on('close', (code) => (code === 0 ? done() : fail(new Error(`${provider} sign-in ended (exit ${code})`))));
  });
}

export function signOut(provider: Provider): void {
  const bin = requireCli(provider);
  const r = run(bin, provider === 'claude' ? ['auth', 'logout'] : ['logout']);
  if (r.status !== 0) throw new Error(`${r.stderr || r.stdout || `${provider} sign-out failed`}`.trim());
}

/** A model the CLI can run and the effort levels it takes. */
export interface AgentModel {
  id: string;
  label: string;
  efforts: string[];
}

const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const CLAUDE_MODELS: AgentModel[] = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5', efforts: CLAUDE_EFFORTS },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', efforts: CLAUDE_EFFORTS },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', efforts: CLAUDE_EFFORTS },
  { id: 'claude-fable-5-2', label: 'Fable 5.2', efforts: CLAUDE_EFFORTS },
];

/** The models a CLI offers: Claude's current family, Codex's own cache of the models the account can use. */
export function agentModels(provider: Provider): AgentModel[] {
  if (provider === 'claude') return CLAUDE_MODELS;
  try {
    const cache = JSON.parse(readFileSync(join(homedir(), '.codex', 'models_cache.json'), 'utf8')) as {
      models?: { slug?: string; display_name?: string; supported_reasoning_levels?: ({ effort?: string } | string)[]; visibility?: string }[];
    };
    return (cache.models ?? [])
      .filter((m) => m.slug && m.visibility !== 'hide')
      .map((m) => ({ id: m.slug!, label: m.display_name ?? m.slug!, efforts: (m.supported_reasoning_levels ?? []).map((r) => (typeof r === 'string' ? r : r.effort ?? '')).filter(Boolean) }));
  } catch {
    return [];
  }
}
