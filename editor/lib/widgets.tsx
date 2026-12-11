// Widgets the agent puts in the chat (MCP tool ui_widget): the person answers by using them, and the answer goes
// back to the agent as their next message, starting with [widget].
import type { EditorModeApi, EditorReact, EditorUi } from '@gameengine/editor-api';
import { EDIT_MODE } from './tabs.tsx';
import { playClip } from './chatBridge.ts';

export interface WidgetInput {
  kind: 'model' | 'capture' | 'clips' | 'choice' | 'save';
  model?: string;
  clips?: string[];
  question?: string;
  options?: string[];
}
interface ModelInfo {
  name: string;
  model: string;
  clips: string[];
}

const MODEL_EXT = ['glb', 'gltf', 'fbx'];
const VIDEO_EXT = ['mp4', 'mov', 'webm', 'mkv', 'm4v'];
const css = {
  box: { border: '1px solid var(--accent, #5b5bd6)', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 },
  row: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' },
  clip: { display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
  muted: { opacity: 0.7, fontSize: 12 },
  answer: { opacity: 0.7, fontSize: 12, fontStyle: 'italic' },
  path: { fontSize: 11, fontFamily: 'monospace', wordBreak: 'break-all' },
} as const;

const stem = (p: string) => p.split('/').pop()!.replace(/\.anim3d\.json$|\.[^.]+$/, '');

export function makeWidget(React: EditorReact, ui: EditorUi) {
  return function Widget(props: { api: EditorModeApi; input: WidgetInput; answer?: string; onAnswer(text: string): void }) {
    const { api, input } = props;
    const [models, setModels] = React.useState<ModelInfo[]>([]);
    const [model, setModel] = React.useState(input.model ?? '');
    const [videos, setVideos] = React.useState<string[]>([]);
    const [inPlace, setInPlace] = React.useState(false);
    const [loop, setLoop] = React.useState(false);
    const [quality, setQuality] = React.useState('full');
    const [busy, setBusy] = React.useState(false);
    const done = props.answer !== undefined;

    const load = () =>
      void api.tools.run('mbench-models', {}).then((r) => {
        if (!r.ok) return;
        const found = (r.result as { models: ModelInfo[] }).models;
        setModels(found);
        setModel((m) => m || found[0]?.model || '');
      });
    React.useEffect(load, []);

    async function addModel() {
      const file = await api.dialogs.pickFile({ title: 'A rigged humanoid model', extensions: MODEL_EXT });
      if (!file) return;
      setBusy(true);
      const r = await api.tools.run('mbench-model-add', { file });
      setBusy(false);
      const v = r.result as { ok?: boolean; model?: string; error?: string } | undefined;
      if (r.ok && v?.ok !== false && v?.model) props.onAnswer(`[widget] model: added and chose ${v.model}`);
      else props.onAnswer(`[widget] model: adding ${file} failed: ${r.error ?? v?.error ?? 'unknown error'}`);
    }
    async function addVideo() {
      const file = await api.dialogs.pickFile({ title: 'A video of one person, whole body in frame', extensions: VIDEO_EXT });
      if (file) setVideos((v) => [...new Set([...v, file])]);
    }

    const modelSelect = (
      <ui.Select
        label="Model"
        value={model}
        options={models.length ? models.map((m) => ({ value: m.model, label: m.name })) : [{ value: '', label: 'No model yet' }]}
        disabled={done || !models.length}
        onChange={setModel}
      />
    );
    const head = input.question && <b style={{ fontSize: 13 }}>{input.question}</b>;
    const footer = done && <span style={css.answer}>{props.answer}</span>;

    if (input.kind === 'choice')
      return (
        <div style={css.box} aria-label="Question">
          {head}
          <div style={css.row}>
            {(input.options ?? []).map((o) => (
              <ui.Button key={o} disabled={done} onClick={() => props.onAnswer(`[widget] choice: ${o}`)}>
                {o}
              </ui.Button>
            ))}
          </div>
          {footer}
        </div>
      );

    if (input.kind === 'model')
      return (
        <div style={css.box} aria-label="Pick a model">
          {head ?? <b style={{ fontSize: 13 }}>Which humanoid?</b>}
          <div style={css.row}>
            {modelSelect}
            <ui.Button disabled={done || !model} onClick={() => props.onAnswer(`[widget] model: ${model}`)}>
              Use it
            </ui.Button>
            <ui.Button disabled={done || busy} onClick={() => void addModel()}>
              {busy ? 'Adding…' : 'Add model…'}
            </ui.Button>
          </div>
          <span style={css.muted}>Use a standard character, or add your own rigged humanoid (.glb, .gltf or .fbx): Add model…, or drop it on the chat.</span>
          {footer}
        </div>
      );

    if (input.kind === 'capture')
      return (
        <div style={css.box} aria-label="Capture from video">
          {head ?? <b style={{ fontSize: 13 }}>Capture from video</b>}
          <div style={css.row}>{modelSelect}</div>
          {videos.map((v) => (
            <span key={v} style={css.path}>
              {v}
            </span>
          ))}
          <div style={css.row}>
            <ui.Button disabled={done} onClick={() => void addVideo()}>
              {videos.length ? 'Add another video…' : 'Pick video…'}
            </ui.Button>
            <label style={css.muted}>
              <input type="checkbox" checked={inPlace} disabled={done} onChange={(e) => setInPlace(e.currentTarget.checked)} /> In place
            </label>
            <label style={css.muted}>
              <input type="checkbox" checked={loop} disabled={done} onChange={(e) => setLoop(e.currentTarget.checked)} /> Loop
            </label>
            <ui.Select
              label="Pose model"
              value={quality}
              options={[
                { value: 'lite', label: 'Lite (fast)' },
                { value: 'full', label: 'Full' },
                { value: 'heavy', label: 'Heavy (slow)' },
              ]}
              disabled={done}
              onChange={setQuality}
            />
          </div>
          <span style={css.muted}>One person, whole body in frame, still camera at hip height, 2–20 s.</span>
          <ui.Button
            active
            disabled={done || !videos.length || !model}
            onClick={() =>
              props.onAnswer(`[widget] capture: model=${model}, root=${inPlace ? 'inPlace' : 'travel'}, loop=${loop}, quality=${quality}, videos:\n${videos.join('\n')}`)
            }
          >
            Capture {videos.length > 1 ? `${videos.length} videos` : ''}
          </ui.Button>
          {footer}
        </div>
      );

    const shown = models.filter((m) => !input.model || m.model === input.model || m.name === input.model);
    const clips = input.clips?.length ? input.clips : shown.flatMap((m) => m.clips);
    return (
      <div style={css.box} aria-label="Clips">
        {head ?? <b style={{ fontSize: 13 }}>{input.kind === 'save' ? 'Save a clip into a game' : 'Clips'}</b>}
        {!clips.length && <span style={css.muted}>No clips yet.</span>}
        {clips.map((c) => (
          <div key={c} style={css.clip}>
            <span title={c}>{stem(c)}</span>
            <span style={css.row}>
              <ui.Button title="Play it in Look beside its video" onClick={() => playClip(c)}>
                Play
              </ui.Button>
              {input.kind === 'save' ? (
                <ui.Button disabled={done} onClick={() => props.onAnswer(`[widget] save: ${c}`)}>
                  Save
                </ui.Button>
              ) : (
                <>
                  <ui.Button disabled={done} onClick={() => props.onAnswer(`[widget] check: ${c}`)}>
                    Check
                  </ui.Button>
                  <ui.Button disabled={done} onClick={() => props.onAnswer(`[widget] fix: ${c}`)}>
                    Fix
                  </ui.Button>
                  <ui.Button disabled={done} onClick={() => props.onAnswer(`[widget] save: ${c}`)}>
                    Save
                  </ui.Button>
                </>
              )}
              <ui.Button title="Fix it by hand in the Edit tab" onClick={() => void api.modes.activate(EDIT_MODE)}>
                Edit
              </ui.Button>
            </span>
          </div>
        ))}
        {footer}
      </div>
    );
  };
}
