// The Generate tab's Look: a clip playing beside the video it came from, frame by frame, to annotate for the chat.
// Everything else (models, captures, checks, fixes, saving) happens in the chat beside it, through its widgets.
import { defineEditorPanel, type EditorModeApi } from '@gameengine/editor-api';
import { makeAnnotator, type AnnotatedFrame } from '../lib/annotate.tsx';
import { makePlayer, type PlayerFrame } from '../lib/player.tsx';
import { PLAY_EVENT, sendToChat } from '../lib/chatBridge.ts';

interface ModelInfo {
  name: string;
  clips: string[];
}

const css = {
  page: { display: 'flex', flexDirection: 'column', gap: 10, padding: 12, height: '100%', boxSizing: 'border-box', overflow: 'auto' },
  row: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  heading: { margin: 0, fontSize: 13, fontWeight: 600 },
  muted: { opacity: 0.7, fontSize: 12 },
  error: { color: 'var(--danger, #e5484d)', fontSize: 12, whiteSpace: 'pre-wrap' },
} as const;

const shortClip = (clip: string) => clip.split('/').pop()!.replace(/\.anim3d\.json$/, '');

export default defineEditorPanel(({ React, ui }) => {
  const Annotator = makeAnnotator(React, ui);
  const Player = makePlayer(React, ui);
  function Generate({ api }: { api: EditorModeApi }) {
    const revision = api.assets.useRevision();
    const [clips, setClips] = React.useState<{ clip: string; label: string }[]>([]);
    const [playing, setPlaying] = React.useState<string | null>(null);
    const [busy, setBusy] = React.useState<string | null>(null);
    const [error, setError] = React.useState<string | null>(null);
    const [annotating, setAnnotating] = React.useState<PlayerFrame | null>(null);
    const known = React.useRef(new Set<string>());

    async function run<T>(label: string, name: string, params: Record<string, unknown>): Promise<T | null> {
      setBusy(label);
      setError(null);
      try {
        const r = await api.tools.run(name, params);
        if (!r.ok) throw new Error(r.error ?? 'failed');
        const v = r.result as T & { ok?: boolean; error?: string; errors?: { message: string; fix?: string }[] };
        if (v && v.ok === false) throw new Error(v.error ?? v.errors?.map((e) => `${e.message}${e.fix ? ` (${e.fix})` : ''}`).join('\n') ?? 'failed');
        return v;
      } catch (e) {
        setError(`${label}: ${(e as Error).message}`);
        return null;
      } finally {
        setBusy(null);
      }
    }

    // A new clip (a capture just made) starts playing; a clip the chat's Play names plays at once.
    React.useEffect(() => {
      void api.tools.run('mbench-models', {}).then((r) => {
        if (!r.ok) return;
        const found = (r.result as { models: ModelInfo[] }).models.flatMap((m) => m.clips.map((clip) => ({ clip, label: `${shortClip(clip)} · ${m.name}` })));
        const fresh = found.find((c) => !known.current.has(c.clip));
        if (fresh && known.current.size) setPlaying(fresh.clip);
        known.current = new Set(found.map((c) => c.clip));
        setClips(found);
      });
    }, [revision]);
    React.useEffect(() => {
      const play = (e: Event) => setPlaying((e as CustomEvent<string>).detail);
      window.addEventListener(PLAY_EVENT, play);
      return () => {
        window.removeEventListener(PLAY_EVENT, play);
      };
    }, []);
    const shown = playing && clips.some((c) => c.clip === playing) ? playing : (clips[0]?.clip ?? null);

    async function saveAnnotation(at: PlayerFrame, frames: AnnotatedFrame[], note: string) {
      setAnnotating(null);
      const parts: string[] = [];
      const images: string[] = [];
      for (const f of frames) {
        const video = at.videos?.[f.frame];
        const pair = await run<{ image: string }>('Saving the annotation', 'mbench-frame-pair', { render: at.renders[f.frame], ...(video ? { video } : {}) });
        const saved = pair && (await run<{ image: string }>('Saving the annotation', 'mbench-annotation-save', { base: pair.image, overlay: f.overlay }));
        if (!saved) return;
        images.push(saved.image);
        const pins = f.pins.map((n, i) => `  ${i + 1}. ${n || '(no note)'}`).join('\n');
        parts.push(`Frame ${f.frame}: ${saved.image}${pins ? `\n${pins}` : ''}`);
      }
      const layout = at.videos ? 'Each picture is the video frame (left) beside the clip (right).' : '';
      const message = [`Annotation on ${at.clip}, ${at.view} view. ${layout}`.trim(), ...parts, note].filter(Boolean).join('\n\n');
      sendToChat({ message, images });
    }

    const url = (p: string) => `${api.assets.thumbnailUrl(p)}?v=${revision}`;

    return (
      <div style={css.page} aria-label="Look">
        <div style={css.row}>
          <h3 style={css.heading}>Look</h3>
          {clips.length > 0 && (
            <ui.Select label="Clip" value={shown ?? ''} options={clips.map((c) => ({ value: c.clip, label: c.label }))} onChange={setPlaying} />
          )}
          {busy && <span style={css.muted}>{busy}…</span>}
          {error && <span style={css.error}>{error}</span>}
        </div>
        <Player api={api} clip={shown} revision={revision} onAnnotate={setAnnotating} />
        {annotating && (
          <Annotator
            frames={annotating.renders.map((r, i) => ({ render: url(r), ...(annotating.videos?.[i] ? { video: url(annotating.videos[i]) } : {}) }))}
            start={annotating.frame}
            label={`${shortClip(annotating.clip)} (${annotating.view})`}
            onClose={() => setAnnotating(null)}
            onSave={(frames, note) => void saveAnnotation(annotating, frames, note)}
          />
        )}
      </div>
    );
  }

  return { id: 'motion-bench.generate', title: 'Look', icon: 'sparkle', render: Generate };
});
