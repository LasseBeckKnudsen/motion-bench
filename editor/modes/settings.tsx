// Settings: the Claude and Codex accounts the chat runs as.
import { defineEditorMode } from '@gameengine/editor-api';
import { SETTINGS_MODE, makeTabs } from '../lib/tabs.tsx';

export default defineEditorMode(({ React, ui }) => ({
  id: SETTINGS_MODE,
  title: 'Motion Bench · Settings',
  icon: '⚙',
  hint: 'Connect your Claude and Codex accounts for the chat',
  toolbar: makeTabs(React, ui),
  panels: [{ panel: 'motion-bench.settings', dock: 'center' }],
}));
