// Chat with Claude Code or Codex beside the app: each message is one `claude -p` / `codex exec` turn (tool mbench-chat),
// connected to the Motion Bench MCP, so the agent captures, checks, fixes, compares and opens clips in this window.
import { defineEditorPanel, type EditorModeApi } from '@gameengine/editor-api';
import { CHAT_EVENT, takeInbox, type ChatInboxItem } from '../lib/chatBridge.ts';
import { agentPrefs } from '../lib/agentPrefs.ts';
import { makeWidget, type WidgetInput } from '../lib/widgets.tsx';

type Provider = 'claude' | 'codex';
interface Picture {
  label: string;
  image: string;
}
type Item =
  | { kind: 'user'; text: string; images?: string[] }
  | { kind: 'text'; text: string }
  | { kind: 'thinking'; text: string }
  | { kind: 'tool'; id: string; name: string; input: unknown; status: 'running' | 'done' | 'failed'; output?: string; images?: Picture[]; answer?: string }
  | { kind: 'error'; message: string }
  | { kind: 'note'; text: string };
interface Chat {
  provider: Provider;
  session?: string;
  items: Item[];
  /** The character this chat captures onto: a workspace model, or empty for one the person brings. */
  character?: string;
}

const CHARACTERS = [
  { value: '', label: 'My own (drag it in)' },
  { value: 'assets/models/standard-female/standard-female.glb', label: 'Standard female' },
  { value: 'assets/models/standard-male/standard-male.glb', label: 'Standard male' },
];

const STORE = 'motion-bench.chat';
const EVENT = '@chat ';

// The chat outlives the panel: switching between Generate and Edit remounts it, and the app may restart.
let chat: Chat = (() => {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '') as Chat;
  } catch {
    return { provider: 'claude', items: [] };
  }
})();
let running: AbortController | null = null;
/** Messages from other panels (annotations) that wait for the running turn to end. */
const queued: ChatInboxItem[] = [];
const listeners = new Set<() => void>();
function update(next: Partial<Chat>) {
  chat = { ...chat, ...next };
  localStorage.setItem(STORE, JSON.stringify(chat));
  for (const l of listeners) l();
}

/** `mcp__motion-bench__tool_mbench_compare` and `motion-bench.tool_mbench_compare` both read as "compare". */
const NAMED: Record<string, string> = { tool_anim_library_check: 'Check clip', tool_anim_library_fix: 'Fix clip' };
const toolLabel = (name: string) =>
  NAMED[name.replace(/^mcp__motion-bench__|^motion-bench\./, '')] ??
  name
    .replace(/^mcp__motion-bench__|^motion-bench\./, '')
    .replace(/^tool_mbench_|^tool_/, '')
    .replace(/^anim3d_/, 'anim3d ')
    .replace(/_/g, ' ');

function apply(items: Item[], e: Record<string, any>): Item[] {
  if (e.kind === 'tool') {
    const at = items.findIndex((i) => i.kind === 'tool' && i.id === e.id);
    if (at < 0) return [...items, { ...(e as Item & { kind: 'tool' }) }];
    const prev = items[at] as Item & { kind: 'tool' };
    const merged = { ...prev, status: e.status, output: e.output ?? prev.output, images: e.images ?? prev.images };
    return items.map((i, n) => (n === at ? merged : i));
  }
  if (e.kind === 'text' || e.kind === 'thinking') return [...items, { kind: e.kind, text: e.text }];
  if (e.kind === 'error') return [...items, { kind: 'error', message: e.message }];
  return items;
}

const css = {
  root: { display: 'flex', flexDirection: 'column', height: '100%', fontSize: 13 },
  head: { display: 'flex', gap: 6, alignItems: 'center', padding: 8, borderBottom: '1px solid var(--border, #3333)' },
  list: { flex: 1, overflow: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 },
  user: { alignSelf: 'flex-end', maxWidth: '85%', background: 'var(--accent-soft, #5b5bd622)', borderRadius: 10, padding: '6px 10px', whiteSpace: 'pre-wrap' },
  text: { whiteSpace: 'pre-wrap', lineHeight: 1.45 },
  thinking: { opacity: 0.55, fontStyle: 'italic', whiteSpace: 'pre-wrap', fontSize: 12 },
  tool: { border: '1px solid var(--border, #3333)', borderRadius: 8, padding: '4px 8px', fontSize: 12 },
  output: { fontFamily: 'monospace', fontSize: 11, whiteSpace: 'pre-wrap', maxHeight: 200, overflow: 'auto', opacity: 0.8, margin: '4px 0 0' },
  error: { color: 'var(--danger, #e5484d)', whiteSpace: 'pre-wrap', fontSize: 12 },
  note: { opacity: 0.6, fontSize: 12, textAlign: 'center' },
  pick: { display: 'flex', justifyContent: 'center', marginTop: 12 },
  welcome: { margin: 'auto 8px', padding: 16, border: '2px dashed var(--border, #3335)', borderRadius: 12, textAlign: 'center', lineHeight: 1.5, opacity: 0.85 },
  dragging: { outline: '2px dashed var(--accent, #5b5bd6)', outlineOffset: -4, background: 'var(--accent-soft, #5b5bd611)' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 6, marginTop: 6 },
  figure: { margin: 0, fontSize: 10 },
  image: { width: '100%', borderRadius: 4, background: '#0002' },
  composer: { display: 'flex', gap: 6, padding: 8, borderTop: '1px solid var(--border, #3333)', alignItems: 'flex-end' },
  input: { flex: 1, minHeight: 38, maxHeight: 160, resize: 'vertical', font: 'inherit', padding: 6, borderRadius: 6, border: '1px solid var(--border, #3335)', background: 'transparent', color: 'inherit' },
} as const;

const STATUS = { running: '…', done: '✓', failed: '✕' } as const;

const isWidget = (name: string) => /ui_widget$/.test(name);
const WELCOME = 'Drag in a rigged humanoid character (.glb, .gltf, .fbx) and one or more videos of a person to build animations from, anywhere on this chat. Or just ask.';

export default defineEditorPanel(({ React, ui }) => {
  const Widget = makeWidget(React, ui);
  function ChatPanel({ api }: { api: EditorModeApi }) {
    const [, redraw] = React.useState(0);
    const [draft, setDraft] = React.useState('');
    const [dragging, setDragging] = React.useState(false);
    const end = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
      const l = () => redraw((n) => n + 1);
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    }, []);
    React.useEffect(() => {
      end.current?.scrollIntoView({ block: 'end' });
    }, [chat.items.length]);

    // Annotations and other panels' messages go to this session, or start one; while a turn runs they wait their turn.
    React.useEffect(() => {
      const take = () => {
        queued.push(...takeInbox());
        void next();
      };
      take();
      window.addEventListener(CHAT_EVENT, take);
      return () => {
        window.removeEventListener(CHAT_EVENT, take);
      };
    }, []);

    async function next() {
      const item = running ? undefined : queued.shift();
      if (item) await turn(item.message, item.images);
    }

    function send() {
      const message = draft.trim();
      if (!message || running) return;
      setDraft('');
      // The first message carries the character picked under the welcome, so the agent does not ask for one.
      const pick = CHARACTERS.find((c) => c.value && c.value === chat.character);
      void turn(chat.items.length || !pick ? message : `${message}\n\n[character] Use ${pick.label}: ${pick.value}`);
    }

    async function turn(message: string, images?: string[]) {
      running = new AbortController();
      update({ items: [...chat.items, { kind: 'user', text: message, ...(images ? { images } : {}) }] });
      const r = await api.tools.run(
        'mbench-chat',
        (() => {
          const { model, effort } = agentPrefs(chat.provider);
          return { provider: chat.provider, message, effort, ...(model ? { model } : {}), ...(chat.session ? { session: chat.session } : {}), ...(images ? { images } : {}) };
        })(),
        {
          signal: running.signal,
          onLog: (line) => {
            const at = line.indexOf(EVENT);
            if (at < 0) return;
            const e = JSON.parse(line.slice(at + EVENT.length)) as Record<string, any>;
            if (e.kind === 'session') update({ session: e.id });
            else update({ items: apply(chat.items, e) });
          },
        },
      );
      const stopped = running.signal.aborted;
      running = null;
      // Cards left running had no answer: the turn ended under them.
      const items = chat.items.map((i) => (i.kind === 'tool' && i.status === 'running' ? { ...i, status: 'failed' as const } : i));
      if (stopped) items.push({ kind: 'note', text: 'Stopped' });
      else if (!r.ok) items.push({ kind: 'error', message: r.error ?? 'the turn failed' });
      update({ items });
      void next();
    }

    function answer(at: number, text: string) {
      update({ items: chat.items.map((i, n) => (n === at && i.kind === 'tool' ? { ...i, answer: text } : i)) });
      queued.push({ message: text });
      void next();
    }

    // Dropped files become their paths in the message, one per line.
    function drop(files: FileList) {
      const paths = [...files].map((f) => api.dialogs.pathForFile(f)).filter(Boolean);
      if (paths.length) setDraft((d) => [d.trim(), ...paths].filter(Boolean).join('\n'));
    }

    function newChat(provider: Provider = chat.provider) {
      running?.abort();
      update({ provider, session: undefined, items: [], character: chat.character });
    }

    const picture = (p: Picture) => {
      const url = api.assets.thumbnailUrl(p.image);
      return (
        <figure key={p.image} style={css.figure}>
          {url && <img style={css.image} src={url} alt={p.label} />}
          <figcaption>{p.label}</figcaption>
        </figure>
      );
    };

    return (
      <div
        style={{ ...css.root, ...(dragging ? css.dragging : {}) }}
        onDragOver={(e) => {
          if (![...e.dataTransfer.types].includes('Files')) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          drop(e.dataTransfer.files);
        }}
      >
        <div style={css.head}>
          <ui.Select
            label="Agent"
            value={chat.provider}
            options={[
              { value: 'claude', label: 'Claude' },
              { value: 'codex', label: 'Codex' },
            ]}
            disabled={!!running}
            onChange={(v: string) => newChat(v as Provider)}
          />
          <ui.Button disabled={!chat.items.length} onClick={() => newChat()}>
            New chat
          </ui.Button>
        </div>
        <div style={css.list} aria-label="Conversation">
          {!chat.items.length && (
            <div style={css.welcome}>
              {WELCOME}
              <div style={css.pick}>
                <ui.Select label="Character" showLabel value={chat.character ?? ''} options={CHARACTERS} onChange={(character: string) => update({ character })} />
              </div>
            </div>
          )}
          {chat.items.map((i, n) => {
            if (i.kind === 'user')
              return (
                <div key={n} style={css.user}>
                  {i.text}
                  {i.images && <div style={css.grid}>{i.images.map((image) => picture({ label: '', image }))}</div>}
                </div>
              );
            if (i.kind === 'text') return <div key={n} style={css.text}>{i.text}</div>;
            if (i.kind === 'thinking') return <div key={n} style={css.thinking}>{i.text}</div>;
            if (i.kind === 'error') return <div key={n} style={css.error}>{i.message}</div>;
            if (i.kind === 'note') return <div key={n} style={css.note}>{i.text}</div>;
            if (isWidget(i.name) && i.input) return <Widget key={n} api={api} input={i.input as WidgetInput} answer={i.answer} onAnswer={(t) => answer(n, t)} />;
            return (
              <div key={n} style={css.tool}>
                <details>
                  <summary>
                    {STATUS[i.status]} {toolLabel(i.name)}
                  </summary>
                  <pre style={css.output}>{JSON.stringify(i.input, null, 1)}</pre>
                  {i.output && <pre style={css.output}>{i.output}</pre>}
                </details>
                {i.images && <div style={css.grid}>{i.images.map(picture)}</div>}
              </div>
            );
          })}
          {running && <span style={css.note}>Working…</span>}
          <div ref={end} />
        </div>
        <div style={css.composer}>
          <textarea
            aria-label="Message"
            style={css.input}
            value={draft}
            placeholder={`Message ${chat.provider === 'claude' ? 'Claude' : 'Codex'}…`}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          {running ? (
            <ui.Button onClick={() => running?.abort()}>Stop</ui.Button>
          ) : (
            <ui.Button disabled={!draft.trim()} onClick={send}>
              Send
            </ui.Button>
          )}
        </div>
      </div>
    );
  }

  return { id: 'motion-bench.chat', title: 'Chat', icon: 'sparkle', render: ChatPanel };
});
