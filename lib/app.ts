// The open Motion Bench window, for agents: switch its tab, open a clip in Edit, and see it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gameengine } from './engine.ts';

export const APP_TOOLS = [
  {
    name: 'app_show',
    description: 'Switches the open Motion Bench window to its Generate tab (capture, check, fix, compare) or its Edit tab (joints, view, channels, timeline, graph).',
    inputSchema: { type: 'object', properties: { tab: { type: 'string', enum: ['generate', 'edit'] } }, required: ['tab'] },
  },
  {
    name: 'app_open',
    description:
      'Opens a clip in the Edit tab of the open Motion Bench window, so the person sees what you changed. model is the model folder name (humanoid for builtin:humanoid), clip the clip file name without .anim3d.json.',
    inputSchema: { type: 'object', properties: { model: { type: 'string' }, clip: { type: 'string' } }, required: ['model', 'clip'] },
  },
  {
    name: 'ui_widget',
    description: `Shows the person a widget in the chat and ends with their answer as their next message, so end your turn right after calling it.
- model: pick or add the rigged humanoid to work on (use it whenever no model is chosen yet).
- capture: pick a video and the capture options (in place, loop, pose model); answers the video path and options for tool_mbench_capture.
- clips: clips with Play (in the Look player), Check, Fix and Edit; answers the clip and the action.
- choice: a question with up to 6 options (question, options).
- save: a model's clips with Save; answers the clip to save with tool_mbench_save.`,
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['model', 'capture', 'clips', 'choice', 'save'] },
        model: { type: 'string', description: 'clips, save: the model whose clips to list' },
        clips: { type: 'array', items: { type: 'string' }, description: 'clips, save: just these clips (workspace paths); give them whenever you mean particular clips, such as the one just captured' },
        question: { type: 'string', description: 'choice: what to ask; others: an optional line above the widget' },
        options: { type: 'array', items: { type: 'string' }, description: 'choice: the answers to offer' },
      },
      required: ['kind'],
    },
  },
  {
    name: 'app_screenshot',
    description: 'A picture of the open Motion Bench window as the person sees it now.',
    inputSchema: { type: 'object', properties: {} },
  },
];

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

export async function runAppTool(workspace: string, name: string, args: Record<string, unknown>): Promise<Content[]> {
  const editor = (argv: string[]) => gameengine(['editor', ...argv, '--project', workspace], { cwd: workspace });
  if (name === 'app_show') {
    await editor(['layout', `motion-bench.${args.tab === 'edit' ? 'edit' : 'generate'}`]);
    return [{ type: 'text', text: `showing ${args.tab}` }];
  }
  if (name === 'app_open') {
    await editor(['layout', 'motion-bench.edit']);
    // Agents pass these in every spelling: builtin:humanoid or humanoid, a stem or the clip's path.
    const model = String(args.model).replace(/^builtin:/, '').split('/').filter(Boolean).pop()!.replace(/\.(glb|gltf|fbx)$/, '');
    const clip = String(args.clip).split('/').pop()!.replace(/\.anim3d\.json$/, '');
    await editor(['ui', 'set', 'Character', model]);
    await editor(['ui', 'set', '3D clip', clip]);
    return [{ type: 'text', text: `opened ${model}/${clip} in Edit` }];
  }
  if (name === 'ui_widget')
    return [{ type: 'text', text: `The ${String(args.kind)} widget is showing in the chat. End your turn now: the person's answer arrives as their next message.` }];
  const file = join(workspace, 'previews', 'app.png');
  await editor(['screenshot', file]);
  return [{ type: 'image', data: readFileSync(file).toString('base64'), mimeType: 'image/png' }];
}
