// The Look player: a clip playing on its model, beside the video it came from, frame by frame.
import type { EditorModeApi, EditorReact, EditorUi } from '@gameengine/editor-api';

export interface PlayerFrame {
  clip: string;
  frame: number;
  view: string;
  render: string;
  video?: string;
  /** Every frame's pictures (workspace paths), so an annotation can move through the clip. */
  renders: string[];
  videos: string[] | null;
}

interface Frames {
  fps: number;
  renders: string[];
  video: string[] | null;
}

const VIEWS = ['three-quarter', 'front', 'side', 'back', 'top'];

const css = {
  root: { display: 'flex', flexDirection: 'column', gap: 8 },
  stage: { display: 'flex', gap: 6, justifyContent: 'center', background: '#0002', borderRadius: 8, padding: 6, minHeight: 200 },
  half: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, fontSize: 11, opacity: 0.95 },
  image: { width: '100%', maxHeight: '58vh', objectFit: 'contain', borderRadius: 6 },
  bar: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' },
  slider: { flex: 1, minWidth: 120 },
  count: { fontFamily: 'monospace', fontSize: 12, minWidth: 70, textAlign: 'right' },
  muted: { opacity: 0.7, fontSize: 12 },
} as const;

export function makePlayer(React: EditorReact, ui: EditorUi) {
  return function Player(props: { api: EditorModeApi; clip: string | null; revision: number; onAnnotate(f: PlayerFrame): void }) {
    const { api, clip } = props;
    const [view, setView] = React.useState('three-quarter');
    const [frames, setFrames] = React.useState<Frames | null>(null);
    const [loading, setLoading] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);
    const [frame, setFrame] = React.useState(0);
    const [playing, setPlaying] = React.useState(false);
    const stamp = React.useRef(Date.now());
    const started = React.useRef('');

    React.useEffect(() => {
      if (!clip) return;
      let live = true;
      setLoading(true);
      setError(null);
      void api.tools.run('mbench-frames', { clip, view }).then((r) => {
        if (!live) return;
        setLoading(false);
        const v = r.result as (Frames & { ok?: boolean; error?: string }) | undefined;
        if (!r.ok || !v || v.ok === false) return setError(r.error ?? v?.error ?? 'could not render the clip');
        stamp.current = Date.now();
        // Load every frame up front so playback never waits on one.
        for (const p of [...v.renders, ...(v.video ?? [])]) new Image().src = url(p);
        setFrames(v);
        setFrame((f) => Math.min(f, v.renders.length - 1));
        // A new clip or view starts playing; a refresh after a workspace change (an annotation saved) leaves it as it was.
        const key = `${clip}|${view}`;
        if (started.current !== key) {
          started.current = key;
          setFrame(0);
          setPlaying(true);
        }
      });
      return () => {
        live = false;
      };
    }, [clip, view, props.revision]);

    const count = frames?.renders.length ?? 0;
    React.useEffect(() => {
      if (!playing || !count) return;
      const t = setInterval(() => setFrame((f) => (f + 1) % count), 1000 / (frames?.fps ?? 30));
      return () => {
        clearInterval(t);
      };
    }, [playing, count]);

    const url = (p: string) => `${api.assets.thumbnailUrl(p)}?v=${stamp.current}`;
    const step = (d: number) => {
      setPlaying(false);
      setFrame((f) => (f + d + count) % count);
    };
    const annotate = () => {
      if (!frames || !clip) return;
      setPlaying(false);
      props.onAnnotate({ clip, frame, view, render: frames.renders[frame], video: frames.video?.[frame], renders: frames.renders, videos: frames.video });
    };

    if (!clip) return <span style={css.muted}>Capture a video, or pick a clip, and it plays here beside its video.</span>;
    return (
      <div
        style={css.root}
        tabIndex={0}
        aria-label="Player"
        onKeyDown={(e) => {
          if (e.key === ' ') (e.preventDefault(), setPlaying((p) => !p));
          if (e.key === 'ArrowLeft') step(-1);
          if (e.key === 'ArrowRight') step(1);
        }}
      >
        <div style={css.stage}>
          {loading && !frames && <span style={css.muted}>Rendering every frame…</span>}
          {error && <span style={css.muted}>{error}</span>}
          {frames?.video && (
            <div style={css.half}>
              <img style={css.image} src={url(frames.video[frame] ?? frames.video[frames.video.length - 1])} alt={`video frame ${frame}`} />
              <span>video</span>
            </div>
          )}
          {frames && (
            <div style={css.half}>
              <img style={css.image} src={url(frames.renders[frame])} alt={`clip frame ${frame}`} />
              <span>clip · {view}</span>
            </div>
          )}
        </div>
        <div style={css.bar}>
          <ui.Button aria-label="First frame" disabled={!count} onClick={() => (setPlaying(false), setFrame(0))}>
            ⏮
          </ui.Button>
          <ui.Button aria-label="Previous frame" disabled={!count} onClick={() => step(-1)}>
            ◀
          </ui.Button>
          <ui.Button aria-label={playing ? 'Pause' : 'Play'} disabled={!count} onClick={() => setPlaying((p) => !p)}>
            {playing ? '❚❚' : '▶'}
          </ui.Button>
          <ui.Button aria-label="Next frame" disabled={!count} onClick={() => step(1)}>
            ▶︎|
          </ui.Button>
          <input
            type="range"
            aria-label="Frame"
            style={css.slider}
            min={0}
            max={Math.max(0, count - 1)}
            value={frame}
            disabled={!count}
            onChange={(e) => {
              setPlaying(false);
              setFrame(Number(e.currentTarget.value));
            }}
          />
          <span style={css.count}>
            {frame} / {Math.max(0, count - 1)}
          </span>
          <ui.Select label="View" value={view} options={VIEWS.map((v) => ({ value: v, label: v }))} onChange={setView} />
          <ui.Button disabled={!count} title="Pause and draw on this frame; it goes to the chat" onClick={annotate}>
            Annotate
          </ui.Button>
        </div>
      </div>
    );
  };
}
