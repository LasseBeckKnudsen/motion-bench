// Settings: the person's Claude Code and Codex accounts, which the chat runs as.
import { defineTool } from '@gameengine/tools';
import { accountStatus, agentModels, signIn, signOut, type Provider } from '../lib/agents.ts';

const provider = (p: unknown): Provider => {
  if (p !== 'claude' && p !== 'codex') throw new Error('provider is claude or codex');
  return p;
};

export const accounts = defineTool({
  name: 'mbench-accounts',
  description: 'Whether Claude Code and Codex are installed on this machine and signed in, with version, sign-in method and the models (with effort levels) each can run.',
  params: {},
  async run() {
    return { ok: true, accounts: (['claude', 'codex'] as const).map((p) => ({ ...accountStatus(p), models: agentModels(p) })) };
  },
});

export const accountSignIn = defineTool({
  name: 'mbench-sign-in',
  description: "Signs in to Claude Code or Codex with the CLI's own browser flow (it opens the browser; the log carries the sign-in link).",
  params: { provider: { type: 'string', description: 'claude or codex' } },
  required: ['provider'],
  async run(a, ctx) {
    const p = provider(a.provider);
    await signIn(p, (line) => ctx.log(line));
    return { ok: true, account: accountStatus(p) };
  },
});

export const accountSignOut = defineTool({
  name: 'mbench-sign-out',
  description: 'Signs out of Claude Code or Codex on this machine (every app using that CLI is signed out too).',
  params: { provider: { type: 'string', description: 'claude or codex' } },
  required: ['provider'],
  async run(a) {
    const p = provider(a.provider);
    signOut(p);
    return { ok: true, account: accountStatus(p) };
  },
});
