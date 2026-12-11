// `mbench mcp`: the engine's MCP server on the workspace, narrowed to the animation tools, plus the skills.
// MCP over stdio is one JSON-RPC message per line, so the front reads, edits and passes lines.
import { spawn } from 'node:child_process';
import { APP_TOOLS, runAppTool } from './app.ts';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { gameengineBin } from './engine.ts';
import { listSkills, readSkill } from './skills.ts';

// Capture goes through tool_mbench_capture (it keeps the video for comparison); the library's own tools stay out.
const ALLOWED = /^(anim3d_|tool_anim_library_(check|fix)$|tool_mbench_)/;

interface Message {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  params?: { name?: string; arguments?: Record<string, unknown> };
  result?: Record<string, unknown>;
}

function ownTools(workspace: string) {
  const names = listSkills(workspace).map((s) => s.name);
  return [
    {
      name: 'skills_list',
      description: 'Lists the skills for this server (motion-bench, mocap, animation-3d-agent) with when to read each.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'skill_get',
      description: `Returns a skill's full text. Read motion-bench first, then the one the task needs: ${names.join(', ')}.`,
      inputSchema: { type: 'object', properties: { name: { type: 'string', enum: names } }, required: ['name'] },
    },
    ...APP_TOOLS,
  ];
}

function instructions(workspace: string): string {
  const skills = listSkills(workspace)
    .map((s) => `- ${s.name}: ${s.description}`)
    .join('\n');
  return `Motion Bench: humanoid animation from video (capture, automatic check and fix, comparison with the video, keyed edits) in the workspace ${workspace}. Before the first task, call skill_get with name "motion-bench"; read the others when the task needs them:\n${skills}`;
}

/** Pictures one answer may carry: enough for a 6-frame comparison in two views, small enough for an agent's context. */
const MAX_IMAGES = 18;
const MAX_IMAGE_BYTES = 4 << 20;

/** The answer of a tool that lists `images` (workspace paths), with each picture attached for the agent to see. */
function withImages(workspace: string, result: Record<string, unknown>): Record<string, unknown> {
  const content = result.content as { type: string; text?: string }[] | undefined;
  const body = content?.find((c) => c.type === 'text')?.text;
  if (!body) return result;
  let parsed: { images?: { label: string; image: string }[]; result?: { images?: { label: string; image: string }[] } };
  try {
    parsed = JSON.parse(body) as typeof parsed;
  } catch {
    return result;
  }
  const images = parsed.images ?? parsed.result?.images ?? [];
  const extra = images.slice(0, MAX_IMAGES).flatMap((p) => {
    const file = join(workspace, p.image);
    if (!existsSync(file) || statSync(file).size > MAX_IMAGE_BYTES) return [{ type: 'text', text: `${p.label}: ${p.image} (not attached)` }];
    return [
      { type: 'text', text: p.label },
      { type: 'image', data: readFileSync(file).toString('base64'), mimeType: p.image.endsWith('.gif') ? 'image/gif' : 'image/png' },
    ];
  });
  return extra.length ? { ...result, content: [...(content ?? []), ...extra] } : result;
}

function text(id: Message['id'], body: string, isError = false): Message {
  return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: body }], isError } };
}

export function serveMcp(workspace: string): Promise<void> {
  const engine = spawn(process.execPath, [gameengineBin(), 'mcp', '--project', workspace], {
    cwd: workspace,
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
  });
  const pending = new Map<Message['id'], string>();
  const send = (m: Message) => process.stdout.write(`${JSON.stringify(m)}\n`);

  createInterface({ input: process.stdin }).on('line', (line) => {
    let m: Message;
    try {
      m = JSON.parse(line) as Message;
    } catch {
      return void engine.stdin.write(`${line}\n`);
    }
    if (m.method === 'tools/call' && ownTools(workspace).some((t) => t.name === m.params?.name)) {
      if (m.params?.name?.startsWith('app_') || m.params?.name === 'ui_widget') {
        const id = m.id;
        return void runAppTool(workspace, m.params.name, m.params.arguments ?? {}).then(
          (content) => send({ jsonrpc: '2.0', id, result: { content } } as Message),
          (e: Error) => send(text(id, `${e.message} (is the Motion Bench window open? mbench ui opens it)`, true)),
        );
      }
      try {
        const body =
          m.params?.name === 'skills_list'
            ? JSON.stringify(listSkills(workspace).map(({ name, description }) => ({ name, description })), null, 2)
            : readSkill(workspace, String(m.params?.arguments?.name));
        return send(text(m.id, body));
      } catch (e) {
        return send(text(m.id, (e as Error).message, true));
      }
    }
    if (m.method === 'tools/call' && m.params?.name && !ALLOWED.test(m.params.name)) return send(text(m.id, `${m.params.name} is not available in Motion Bench`, true));
    if (m.id !== undefined && m.method) pending.set(m.id, m.method === 'tools/call' ? `tools/call ${m.params?.name ?? ''}` : m.method);
    engine.stdin.write(`${line}\n`);
  });

  createInterface({ input: engine.stdout }).on('line', (line) => {
    let m: Message;
    try {
      m = JSON.parse(line) as Message;
    } catch {
      return void process.stdout.write(`${line}\n`);
    }
    const method = m.id !== undefined && !m.method ? pending.get(m.id) : undefined;
    if (method) pending.delete(m.id);
    if (method === 'initialize' && m.result) m.result = { ...m.result, instructions: instructions(workspace) };
    if (method === 'tools/list' && m.result) {
      const tools = (m.result.tools as { name: string }[]).filter((t) => ALLOWED.test(t.name));
      m.result = { ...m.result, tools: [...ownTools(workspace), ...tools] };
    }
    if (method?.startsWith('tools/call tool_mbench_') && m.result) m.result = withImages(workspace, m.result);
    send(m);
  });

  return new Promise((done) => {
    engine.on('exit', (code) => {
      process.exitCode = code ?? 0;
      done();
    });
    process.stdin.on('end', () => engine.stdin.end());
  });
}
