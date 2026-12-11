// The model and effort each agent's chat turns use, chosen in Settings. Empty model means the CLI's own default.
export type Provider = 'claude' | 'codex';
export interface AgentPrefs {
  model: string;
  effort: string;
}

const STORE = 'motion-bench.agents';
export const DEFAULT_EFFORT = 'medium';

export function agentPrefs(p: Provider): AgentPrefs {
  try {
    const all = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Record<Provider, Partial<AgentPrefs>>>;
    return { model: all[p]?.model ?? '', effort: all[p]?.effort ?? DEFAULT_EFFORT };
  } catch {
    return { model: '', effort: DEFAULT_EFFORT };
  }
}

export function setAgentPrefs(p: Provider, next: AgentPrefs): void {
  let all: Record<string, AgentPrefs> = {};
  try {
    all = JSON.parse(localStorage.getItem(STORE) ?? '{}');
  } catch {}
  localStorage.setItem(STORE, JSON.stringify({ ...all, [p]: next }));
}
