// One chat turn with Claude Code or Codex, connected to this workspace's Motion Bench MCP and the open window.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { defineTool } from '@gameengine/tools';
import { cliEnv, requireCli } from '../lib/agents.ts';
import { fromClaude, fromCodex, type ChatEvent, type Provider } from '../lib/chat.ts';

/** The prefix of a log line that carries one ChatEvent as JSON; the chat panel reads these. */
const EVENT = '@chat ';

const CONTRACT = `You are the assistant inside Motion Bench, an app that turns videos of people into humanoid animation clips.
The person sees the app beside this chat. Work through the motion-bench MCP tools; first call skill_get with name "motion-bench" and follow its loop.
The chat lives in the Generate tab, beside the Look player, which plays a clip beside its video (a new capture plays by itself; Play in a clips widget picks one). The chat is the only place for models, captures, checks, fixes and saving, so offer those through widgets.
A message ending in [character] names the character to capture onto: use it and do not ask.\nWhen the person has not brought a model, ask with the model widget whether to use a standard character (Standard female or Standard male, generic rigged humans) or add their own; never pick for them.\nAsk with widgets instead of prose: call ui_widget (model when no model is chosen, capture to get a video and options, clips to offer clip actions, choice for any other question), then end your turn; the answer comes back as the person's next message, starting with [widget]. A [widget] answer means go on to the next step at once: never say you will show a widget, call ui_widget in that same turn. app_open puts a clip in the Edit tab, which hides this chat: use it only when the person asks to see or edit a clip there. app_screenshot shows you the window.
Dropped files arrive as absolute paths: a .glb/.gltf/.fbx is a model for tool_mbench_model_add, a video is for tool_mbench_capture (one capture per video). If a capture result has warnings (E_MOCAP_GPU_UNAVAILABLE: detection fell back to the CPU), say so in one line with its fix.\nAfter a capture, show the clips widget with clips set to just the new clip. When the person likes a clip, offer the save widget (clips set to that clip); tool_mbench_save copies it with its rig and model into a game project they name.\nPictures from tool_mbench_compare and tool_mbench_preview also appear in the chat for the person. Keep replies short; name clips and frames.`;

function claudeArgs(a: { message: string; session?: string; model?: string; effort?: string; images?: string[] }, mcp: { command: string; args: string[]; env: Record<string, string> }): string[] {
  return [
    '-p',
    a.images?.length ? `${a.message}\n\nPictures for this message (Read each): ${a.images.join(', ')}` : a.message,
    '--output-format',
    'stream-json',
    '--verbose',
    '--mcp-config',
    JSON.stringify({ mcpServers: { 'motion-bench': mcp } }),
    '--strict-mcp-config',
    '--allowedTools',
    'mcp__motion-bench,Read,Glob,Grep',
    '--append-system-prompt',
    CONTRACT,
    ...(a.session ? ['--resume', a.session] : []),
    ...(a.model ? ['--model', a.model] : []),
    '--effort',
    a.effort ?? 'medium',
  ];
}

function codexArgs(a: { message: string; session?: string; model?: string; effort?: string; images?: string[] }, mcp: { command: string; args: string[]; env: Record<string, string> }): string[] {
  const toml = (v: unknown) => JSON.stringify(v);
  return [
    'exec',
    ...(a.session ? ['resume', a.session] : []),
    '--json',
    '--skip-git-repo-check',
    '-c',
    'sandbox_mode="read-only"',
    '-c',
    `mcp_servers.motion-bench.command=${toml(mcp.command)}`,
    '-c',
    `mcp_servers.motion-bench.args=${toml(mcp.args)}`,
    '-c',
    `mcp_servers.motion-bench.env={ MBENCH_WORKSPACE = ${toml(mcp.env.MBENCH_WORKSPACE)} }`,
    '-c',
    'mcp_servers.motion-bench.default_tools_approval_mode="approve"',
    ...(a.model ? ['-m', a.model] : []),
    '-c',
    `model_reasoning_effort=${toml(a.effort ?? 'medium')}`,
    ...(a.images ?? []).flatMap((i) => ['-i', i]),
    '--',
    a.session ? a.message : `${CONTRACT}\n\n${a.message}`,
  ];
}

export const chat = defineTool({
  name: 'mbench-chat',
  description:
    'Runs one chat turn with Claude Code (claude -p) or Codex (codex exec) in the workspace, connected to the Motion Bench MCP. Logs each event as "@chat <json>"; answers the session id to resume with.',
  params: {
    provider: { type: 'string', description: 'claude or codex' },
    message: { type: 'string', description: 'What the person wrote' },
    session: { type: 'string', description: 'The session id from the previous turn, to continue it' },
    model: { type: 'string', description: "A model name the CLI knows; omit for the CLI's default" },
    effort: { type: 'string', description: 'Reasoning effort, e.g. low, medium, high (default medium)' },
    images: { type: 'array', items: { type: 'string' }, description: 'Pictures for this message: workspace paths (an annotation, say)' },
  },
  required: ['provider', 'message'],
  async run(a, ctx) {
    const provider = a.provider as Provider;
    if (provider !== 'claude' && provider !== 'codex') throw new Error('provider is claude or codex');
    const mcp = { command: process.execPath, args: [join(ctx.packageRoot!, 'bin', 'mbench.ts'), 'mcp'], env: { MBENCH_WORKSPACE: ctx.project } };
    const args = provider === 'claude' ? claudeArgs(a, mcp) : codexArgs(a, mcp);
    const child = spawn(requireCli(provider), args, { cwd: ctx.project, env: cliEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    // A cancelled turn ends this process; the CLI goes with it.
    const stop = () => child.kill();
    process.once('exit', stop);
    process.once('SIGTERM', () => (stop(), process.exit(143)));

    let session = a.session;
    let failed: string | undefined;
    const emit = (e: ChatEvent) => {
      if (e.kind === 'session') session = e.id;
      if (e.kind === 'error') failed = e.message;
      ctx.log(EVENT + JSON.stringify(e));
    };
    createInterface({ input: child.stdout }).on('line', (line) => {
      let json: Record<string, unknown>;
      try {
        json = JSON.parse(line);
      } catch {
        return;
      }
      for (const e of provider === 'claude' ? fromClaude(json) : fromCodex(json)) emit(e);
    });
    let stderr = '';
    child.stderr.on('data', (b: Buffer) => (stderr = (stderr + b).slice(-2000)));
    const code = await new Promise<number>((done, fail) => {
      child.on('error', fail);
      child.on('close', (c) => done(c ?? -1));
    });
    process.off('exit', stop);
    if (code !== 0 && !failed) emit({ kind: 'error', message: stderr.trim().split('\n').slice(-3).join('\n') || `${provider} exited ${code}` });
    return { ok: !failed, session, provider };
  },
});
