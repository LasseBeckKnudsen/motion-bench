// Generate: put a model in, capture a video onto it, check, fix and compare it; the chat beside it.
import { defineEditorMode } from '@gameengine/editor-api';
import { GENERATE_MODE, makeTabs } from '../lib/tabs.tsx';

export default defineEditorMode(({ React, ui }) => ({
  id: GENERATE_MODE,
  title: 'Motion Bench · Generate',
  icon: '◐',
  hint: 'Capture a video onto a model, check, fix and compare it with the video',
  toolbar: makeTabs(React, ui),
  panels: [
    { panel: 'motion-bench.chat', dock: 'left', size: 380 },
    { panel: 'motion-bench.generate', dock: 'center' },
  ],
}));
