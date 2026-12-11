// One chat turn with Claude Code (`claude -p`) or Codex (`codex exec`), read into one event model the chat panel draws.

export type Provider = 'claude' | 'codex';

/** What a turn reports, in order. Tools carry an id so a later event can finish the same card. */
export type ChatEvent =
  | { kind: 'session'; id: string }
  | { kind: 'text'; text: string }
  | { kind: 'thinking'; text: string }
  | { kind: 'tool'; id: string; name: string; input: unknown; status: 'running' | 'done' | 'failed'; output?: string; images?: { label: string; image: string }[] }
  | { kind: 'done'; usage?: { input: number; output: number }; cost?: number }
  | { kind: 'error'; message: string };

type Json = Record<string, any>;

/** Pictures a Motion Bench tool answered with (workspace paths), so the chat can show them inline. */
function imagesIn(text: string | undefined): { label: string; image: string }[] | undefined {
  if (!text) return undefined;
  try {
    const v = JSON.parse(text) as Json;
    const list = v.images ?? v.result?.images;
    return Array.isArray(list) && list.length ? list : undefined;
  } catch {
    return undefined;
  }
}

const SHORT = 4000;
const short = (s: string) => (s.length > SHORT ? `${s.slice(0, SHORT)}…` : s);

/** Claude's `--output-format stream-json` lines. */
export function fromClaude(line: Json): ChatEvent[] {
  switch (line.type) {
    case 'system':
      return line.subtype === 'init' && line.session_id ? [{ kind: 'session', id: line.session_id }] : [];
    case 'assistant':
      return (line.message?.content ?? []).flatMap((c: Json): ChatEvent[] => {
        if (c.type === 'text' && c.text) return [{ kind: 'text', text: c.text }];
        if (c.type === 'thinking' && c.thinking) return [{ kind: 'thinking', text: c.thinking }];
        if (c.type === 'tool_use') return [{ kind: 'tool', id: c.id, name: c.name, input: c.input, status: 'running' }];
        return [];
      });
    case 'user':
      return (line.message?.content ?? []).flatMap((c: Json): ChatEvent[] => {
        if (c.type !== 'tool_result') return [];
        const parts: Json[] = typeof c.content === 'string' ? [{ type: 'text', text: c.content }] : (c.content ?? []);
        const text = parts.map((p) => p.text ?? '').join('\n');
        return [{ kind: 'tool', id: c.tool_use_id, name: '', input: undefined, status: c.is_error ? 'failed' : 'done', output: short(text), images: imagesIn(parts[0]?.text) }];
      });
    case 'result':
      return [
        ...(line.is_error ? [{ kind: 'error' as const, message: String(line.result ?? line.subtype ?? 'the turn failed') }] : []),
        { kind: 'done', usage: line.usage && { input: line.usage.input_tokens ?? 0, output: line.usage.output_tokens ?? 0 }, cost: line.total_cost_usd },
      ];
    default:
      return [];
  }
}

/** Codex's `exec --json` lines. */
export function fromCodex(line: Json): ChatEvent[] {
  const item = line.item as Json | undefined;
  switch (line.type) {
    case 'thread.started':
      return [{ kind: 'session', id: line.thread_id }];
    case 'item.started':
    case 'item.completed': {
      if (!item) return [];
      const done = line.type === 'item.completed';
      if (item.type === 'agent_message') return done && item.text ? [{ kind: 'text', text: item.text }] : [];
      if (item.type === 'reasoning') return done && item.text ? [{ kind: 'thinking', text: item.text }] : [];
      const status = !done ? 'running' : item.status === 'failed' || item.error ? 'failed' : 'done';
      if (item.type === 'mcp_tool_call') {
        // A Motion Bench answer is its JSON first, then the pictures it attached (labels and images).
        const parts: Json[] = item.result?.content ?? [];
        const text = item.error?.message ?? parts.map((p) => p.text ?? '').join('\n');
        return [{ kind: 'tool', id: item.id, name: `${item.server}.${item.tool}`, input: item.arguments, status, output: done ? short(text) : undefined, images: done ? imagesIn(parts[0]?.text) : undefined }];
      }
      if (item.type === 'command_execution')
        return [{ kind: 'tool', id: item.id, name: 'shell', input: { command: item.command }, status, output: done ? short(item.aggregated_output ?? '') : undefined }];
      if (item.type === 'file_change') return [{ kind: 'tool', id: item.id, name: 'edit', input: item.changes, status }];
      if (item.type === 'error') return [{ kind: 'error', message: item.message }];
      return [];
    }
    case 'turn.completed':
      return [{ kind: 'done', usage: line.usage && { input: line.usage.input_tokens ?? 0, output: line.usage.output_tokens ?? 0 } }];
    case 'turn.failed':
      return [{ kind: 'error', message: line.error?.message ?? 'the turn failed' }, { kind: 'done' }];
    case 'error':
      return [{ kind: 'error', message: line.message ?? 'error' }];
    default:
      return [];
  }
}
