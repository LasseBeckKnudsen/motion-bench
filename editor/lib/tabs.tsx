// The Generate | Edit | Settings tabs at the top: each is one of Motion Bench's two modes, so switching keeps each tab's layout.
import type { EditorModeApi, EditorReact, EditorUi } from '@gameengine/editor-api';

export const GENERATE_MODE = 'motion-bench.generate';
export const EDIT_MODE = 'motion-bench.edit';
export const SETTINGS_MODE = 'motion-bench.settings';

const TABS = [
  { id: GENERATE_MODE, label: 'Generate' },
  { id: EDIT_MODE, label: 'Edit' },
  { id: SETTINGS_MODE, label: 'Settings' },
];

export function makeTabs(React: EditorReact, ui: EditorUi) {
  return function Tabs({ api }: { api: EditorModeApi }) {
    const active = api.modes.active();
    return (
      <div role="tablist" aria-label="Motion Bench" style={{ display: 'flex', gap: 4 }}>
        {TABS.map((t) => (
          <ui.Button key={t.id} active={active === t.id} aria-label={t.label} onClick={() => void api.modes.activate(t.id)}>
            {t.label}
          </ui.Button>
        ))}
      </div>
    );
  };
}
