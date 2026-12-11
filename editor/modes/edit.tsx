// Edit: the engine's Animation 3D panels, to fix a clip by hand (keys, curves, poses on the engine's render).
import { defineEditorMode } from '@gameengine/editor-api';
import { EDIT_MODE, makeTabs } from '../lib/tabs.tsx';

export default defineEditorMode(({ React, ui }) => ({
  id: EDIT_MODE,
  title: 'Motion Bench · Edit',
  icon: '◑',
  hint: 'Fix a clip by hand: pose joints on the engine render, key, retime and shape curves',
  toolbar: makeTabs(React, ui),
  panels: [
    { builtin: 'anim3dHierarchy', dock: 'left', size: 220 },
    { builtin: 'anim3dView', dock: 'center' },
    { builtin: 'anim3dChannels', dock: 'right', size: 300 },
    { builtin: 'anim3dTimeline', dock: 'bottom', size: 260 },
    { builtin: 'anim3dGraph', dock: 'bottom' },
  ],
}));
