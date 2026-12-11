// The Settings tab: connect Claude Code and Codex, the accounts the chat runs as. Sign-in is each CLI's own browser flow,
// so the account is the same one the person's terminal and other apps use.
import { defineEditorPanel, type EditorModeApi } from '@gameengine/editor-api';
import { agentPrefs, setAgentPrefs, DEFAULT_EFFORT, type AgentPrefs } from '../lib/agentPrefs.ts';

type Provider = 'claude' | 'codex';
interface Account {
  provider: Provider;
  installed: boolean;
  path?: string;
  version?: string;
  signedIn: boolean;
  method?: string;
  email?: string;
  install: string;
  models: { id: string; label: string; efforts: string[] }[];
}
const ALL_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

const NAMES: Record<Provider, { title: string; about: string }> = {
  claude: { title: 'Claude', about: 'Claude Code, with your Claude subscription or an Anthropic Console account.' },
  codex: { title: 'Codex', about: 'OpenAI Codex, with your ChatGPT account or an API key.' },
};

const css = {
  page: { padding: 20, display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 640, overflow: 'auto', height: '100%', boxSizing: 'border-box' },
  heading: { margin: 0, fontSize: 16, fontWeight: 600 },
  card: { border: '1px solid var(--border, #3334)', borderRadius: 10, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 },
  row: { display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 14, fontWeight: 600 },
  muted: { opacity: 0.7, fontSize: 12 },
  good: { color: 'var(--success, #30a46c)', fontSize: 12, fontWeight: 600 },
  bad: { color: 'var(--danger, #e5484d)', fontSize: 12, fontWeight: 600 },
  code: { fontFamily: 'monospace', fontSize: 12, padding: '6px 8px', borderRadius: 6, background: '#0001', userSelect: 'all' },
  log: { fontFamily: 'monospace', fontSize: 11, whiteSpace: 'pre-wrap', opacity: 0.8, wordBreak: 'break-all' },
} as const;

export default defineEditorPanel(({ React, ui }) => {
  function Settings({ api }: { api: EditorModeApi }) {
    const [accounts, setAccounts] = React.useState<Account[] | null>(null);
    const [busy, setBusy] = React.useState<Provider | null>(null);
    const [log, setLog] = React.useState<Partial<Record<Provider, string[]>>>({});
    const [error, setError] = React.useState<string | null>(null);
    const signing = React.useRef<AbortController | null>(null);
    const [prefs, setPrefs] = React.useState<Record<Provider, AgentPrefs>>({ claude: agentPrefs('claude'), codex: agentPrefs('codex') });
    const choose = (p: Provider, next: AgentPrefs) => {
      setAgentPrefs(p, next);
      setPrefs((all) => ({ ...all, [p]: next }));
    };

    async function refresh() {
      const r = await api.tools.run('mbench-accounts', {});
      if (r.ok) setAccounts((r.result as { accounts: Account[] }).accounts);
      else setError(r.error ?? 'could not read the accounts');
    }
    React.useEffect(() => {
      void refresh();
    }, []);

    async function signIn(p: Provider) {
      setBusy(p);
      setError(null);
      setLog((l) => ({ ...l, [p]: [] }));
      signing.current = new AbortController();
      const r = await api.tools.run('mbench-sign-in', { provider: p }, {
        signal: signing.current.signal,
        onLog: (line) => setLog((l) => ({ ...l, [p]: [...(l[p] ?? []).slice(-12), line] })),
      });
      signing.current = null;
      setBusy(null);
      if (!r.ok && r.error && !/cancel/i.test(r.error)) setError(`${NAMES[p].title}: ${r.error}`);
      await refresh();
    }
    async function signOut(p: Provider) {
      setBusy(p);
      const r = await api.tools.run('mbench-sign-out', { provider: p });
      setBusy(null);
      if (!r.ok) setError(`${NAMES[p].title}: ${r.error}`);
      await refresh();
    }

    return (
      <div style={css.page}>
        <h2 style={css.heading}>Accounts</h2>
        <span style={css.muted}>The chat runs as these accounts, through the Claude Code and Codex apps on this computer. Signing in here signs in your terminal too.</span>
        {error && <span style={css.bad}>{error}</span>}
        {!accounts && <span style={css.muted}>Checking…</span>}
        {accounts?.map((a) => (
          <section key={a.provider} style={css.card} aria-label={NAMES[a.provider].title}>
            <div style={css.row}>
              <span style={css.title}>{NAMES[a.provider].title}</span>
              {!a.installed ? (
                <span style={css.bad}>Not installed</span>
              ) : a.signedIn ? (
                <span style={css.good}>Connected{a.email ? ` · ${a.email}` : a.method ? ` · ${a.method}` : ''}</span>
              ) : (
                <span style={css.bad}>Not connected</span>
              )}
            </div>
            <span style={css.muted}>{NAMES[a.provider].about}</span>
            {!a.installed ? (
              <>
                <span style={css.muted}>Install it in Terminal, then press Check again:</span>
                <code style={css.code}>{a.install}</code>
                <div>
                  <ui.Button onClick={() => void refresh()}>Check again</ui.Button>
                </div>
              </>
            ) : (
              <>
                <span style={css.muted}>{a.version}</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  {busy === a.provider && signing.current ? (
                    <ui.Button onClick={() => signing.current?.abort()}>Cancel</ui.Button>
                  ) : a.signedIn ? (
                    <ui.Button aria-label={`Sign out of ${NAMES[a.provider].title}`} disabled={busy !== null} onClick={() => void signOut(a.provider)}>
                      Sign out
                    </ui.Button>
                  ) : (
                    <ui.Button aria-label={`Connect ${NAMES[a.provider].title}`} disabled={busy !== null} onClick={() => void signIn(a.provider)}>
                      Connect…
                    </ui.Button>
                  )}
                </div>
                {busy === a.provider && signing.current && <span style={css.muted}>Finish signing in in your browser.</span>}
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <ui.Select
                    label={`${NAMES[a.provider].title} model`}
                    showLabel
                    value={prefs[a.provider].model}
                    options={[{ value: '', label: 'Default (the CLI\'s own)' }, ...a.models.map((m) => ({ value: m.id, label: m.label }))]}
                    onChange={(model: string) => {
                      const efforts = a.models.find((m) => m.id === model)?.efforts ?? ALL_EFFORTS;
                      const effort = efforts.includes(prefs[a.provider].effort) ? prefs[a.provider].effort : efforts.includes(DEFAULT_EFFORT) ? DEFAULT_EFFORT : efforts[0]!;
                      choose(a.provider, { model, effort });
                    }}
                  />
                  <ui.Select
                    label={`${NAMES[a.provider].title} effort`}
                    showLabel
                    value={prefs[a.provider].effort}
                    options={(a.models.find((m) => m.id === prefs[a.provider].model)?.efforts ?? ALL_EFFORTS).map((e) => ({ value: e, label: e }))}
                    onChange={(effort: string) => choose(a.provider, { ...prefs[a.provider], effort })}
                  />
                </div>
                <span style={css.muted}>New chat turns use these; a running turn keeps what it started with.</span>
                {!!log[a.provider]?.length && <div style={css.log}>{log[a.provider]!.join('\n')}</div>}
              </>
            )}
          </section>
        ))}
      </div>
    );
  }

  return { id: 'motion-bench.settings', title: 'Settings', icon: 'settings', render: Settings };
});
