// Annotating a clip from Look: step through every frame (video beside clip), draw with the pen, drop numbered pins with
// a note each, write what is wrong, save. Each marked frame leaves the page as a transparent PNG of its marks only;
// the tools draw them onto that frame's picture.
import type { EditorReact, EditorUi } from '@gameengine/editor-api';

export interface AnnotatedFrame {
  frame: number;
  /** The marks at the shown size, transparent elsewhere. */
  overlay: string;
  /** The pins' notes in order (pin 1 first). */
  pins: string[];
}

interface Pin {
  x: number;
  y: number;
  note: string;
}
type Mark = { kind: 'stroke'; color: string; points: [number, number][] } | { kind: 'pin'; color: string; pin: Pin };

const COLORS = ['#ff3b30', '#ffcc00', '#34c759', '#0a84ff'];
const PIN_R = 11;

const css = {
  backdrop: { position: 'fixed', inset: 0, background: '#000b', zIndex: 1000, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 20 },
  stage: { position: 'relative', display: 'flex', lineHeight: 0, maxWidth: '92vw' },
  image: { height: 'min(62vh, 560px)', maxWidth: '46vw', objectFit: 'contain', userSelect: 'none' },
  canvas: { position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: 'crosshair', touchAction: 'none' },
  bar: { display: 'flex', gap: 6, alignItems: 'center', background: 'var(--surface, #222)', padding: 8, borderRadius: 10, flexWrap: 'wrap', maxWidth: '92vw' },
  swatch: (c: string, on: boolean) => ({ width: 22, height: 22, borderRadius: 11, background: c, border: on ? '2px solid #fff' : '2px solid transparent', cursor: 'pointer' }),
  slider: { width: 'min(520px, 60vw)' },
  count: { fontFamily: 'monospace', fontSize: 12, color: '#eee', minWidth: 70 },
  pinNote: { position: 'absolute', zIndex: 2, width: 240, lineHeight: 'normal' },
  input: { width: '100%', font: 'inherit', fontSize: 12, padding: 6, borderRadius: 6, border: '1px solid #888', background: '#fff', color: '#111' },
  note: { width: 'min(640px, 90vw)', minHeight: 54, font: 'inherit', fontSize: 13, padding: 8, borderRadius: 8, border: '1px solid #888', background: '#fff', color: '#111' },
  hint: { color: '#ddd', fontSize: 12 },
} as const;

function paint(canvas: HTMLCanvasElement, marks: Mark[]) {
  const g = canvas.getContext('2d')!;
  const s = canvas.width / Math.max(1, canvas.clientWidth);
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  let n = 0;
  for (const m of marks) {
    if (m.kind === 'stroke') {
      g.strokeStyle = m.color;
      g.lineWidth = 3 * s;
      g.beginPath();
      m.points.forEach(([x, y], i) => (i ? g.lineTo(x * s, y * s) : g.moveTo(x * s, y * s)));
      g.stroke();
      continue;
    }
    n += 1;
    g.fillStyle = m.color;
    g.beginPath();
    g.arc(m.pin.x * s, m.pin.y * s, PIN_R * s, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#000';
    g.font = `bold ${13 * s}px sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(n), m.pin.x * s, m.pin.y * s + s);
  }
}

export function makeAnnotator(React: EditorReact, ui: EditorUi) {
  return function Annotator(props: {
    /** Each frame's pictures (URLs to show): the video frame, when there is one, and the clip render. */
    frames: { video?: string; render: string }[];
    start: number;
    label: string;
    onSave(frames: AnnotatedFrame[], note: string): void;
    onClose(): void;
  }) {
    const canvas = React.useRef<HTMLCanvasElement>(null);
    const [frame, setFrame] = React.useState(props.start);
    const [byFrame, setByFrame] = React.useState<Record<number, Mark[]>>({});
    const [tool, setTool] = React.useState<'pen' | 'pin'>('pen');
    const [color, setColor] = React.useState(COLORS[0]);
    const [editing, setEditing] = React.useState<number | null>(null);
    const [note, setNote] = React.useState('');
    const drawing = React.useRef<[number, number][] | null>(null);
    const count = props.frames.length;
    const marks = byFrame[frame] ?? [];
    const setMarks = (f: (m: Mark[]) => Mark[]) => setByFrame((b) => ({ ...b, [frame]: f(b[frame] ?? []) }));

    const fit = () => {
      const c = canvas.current;
      if (!c) return;
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.round(c.clientWidth * dpr);
      c.height = Math.round(c.clientHeight * dpr);
      paint(c, marks);
    };
    React.useEffect(() => {
      if (canvas.current) paint(canvas.current, marks);
    }, [byFrame, frame]);
    const go = (f: number) => {
      setEditing(null);
      setFrame(((f % count) + count) % count);
    };
    React.useEffect(() => {
      const keys = (e: KeyboardEvent) => {
        if ((e.target as HTMLElement).tagName === 'TEXTAREA' || (e.target as HTMLElement).tagName === 'INPUT') return;
        if (e.key === 'Escape' && editing === null) props.onClose();
        if (e.key === 'ArrowLeft') go(frame - 1);
        if (e.key === 'ArrowRight') go(frame + 1);
        if ((e.metaKey || e.ctrlKey) && e.key === 'z') setMarks((m) => m.slice(0, -1));
      };
      // ⌘/Ctrl+A again stops annotating and ⌘/Ctrl+S saves, as in the engine's annotation; claimed before the editor sees them.
      const commands = (e: KeyboardEvent) => {
        if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
        const key = e.key.toLowerCase();
        const typing = ['TEXTAREA', 'INPUT'].includes((e.target as HTMLElement).tagName);
        if (key === 's' || (key === 'a' && !typing)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (e.repeat) return;
          if (key === 'a') props.onClose();
          else if (marked.length || note.trim()) save();
        }
      };
      window.addEventListener('keydown', keys);
      window.addEventListener('keydown', commands, true);
      return () => {
        window.removeEventListener('keydown', keys);
        window.removeEventListener('keydown', commands, true);
      };
    }, [editing, frame, byFrame, note]);

    const at = (e: { currentTarget: Element; clientX: number; clientY: number }): [number, number] => {
      const r = e.currentTarget.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const pinsOf = (m: Mark[]) => m.filter((x): x is Mark & { kind: 'pin' } => x.kind === 'pin');
    const marked = Object.entries(byFrame)
      .filter(([, m]) => m.length)
      .map(([f]) => Number(f))
      .sort((a, b) => a - b);

    function save() {
      const c = canvas.current!;
      const out = marked.map((f) => {
        paint(c, byFrame[f]);
        return { frame: f, overlay: c.toDataURL('image/png'), pins: pinsOf(byFrame[f]).map((p) => p.pin.note) };
      });
      paint(c, marks);
      props.onSave(out, note.trim());
    }

    const pictures = props.frames[frame];
    const editingPin = editing !== null ? (marks[editing] as Mark & { kind: 'pin' }) : null;
    const pins = pinsOf(marks);

    return (
      <div style={css.backdrop} role="dialog" aria-label={`Annotate ${props.label}`}>
        <div style={css.bar}>
          <ui.Button active={tool === 'pen'} onClick={() => setTool('pen')}>
            Pen
          </ui.Button>
          <ui.Button active={tool === 'pin'} title="Click to drop a numbered pin and write a note on it" onClick={() => setTool('pin')}>
            Pin
          </ui.Button>
          {COLORS.map((c) => (
            <span key={c} role="button" aria-label={`Colour ${c}`} style={css.swatch(c, c === color)} onClick={() => setColor(c)} />
          ))}
          <ui.Button disabled={!marks.length} onClick={() => setMarks((m) => m.slice(0, -1))}>
            Undo
          </ui.Button>
          <ui.Button disabled={!marks.length} title="Clear this frame's marks" onClick={() => setMarks(() => [])}>
            Clear
          </ui.Button>
          <ui.Button onClick={props.onClose}>Cancel</ui.Button>
          <ui.Button active disabled={!marked.length && !note.trim()} title="Send every marked frame and the notes to the chat" onClick={save}>
            Save to chat{marked.length > 1 ? ` (${marked.length} frames)` : ''}
          </ui.Button>
        </div>
        <div style={css.stage}>
          {pictures.video && <img style={css.image} src={pictures.video} alt={`video frame ${frame}`} draggable={false} onLoad={fit} />}
          <img style={css.image} src={pictures.render} alt={`clip frame ${frame}`} draggable={false} onLoad={fit} />
          <canvas
            ref={canvas}
            style={css.canvas}
            onPointerDown={(e) => {
              if (editing !== null) return;
              const p = at(e);
              if (tool === 'pin') {
                setMarks((m) => [...m, { kind: 'pin', color, pin: { x: p[0], y: p[1], note: '' } }]);
                setEditing(marks.length);
                return;
              }
              e.currentTarget.setPointerCapture(e.pointerId);
              drawing.current = [p];
            }}
            onPointerMove={(e) => {
              if (!drawing.current) return;
              drawing.current.push(at(e));
              paint(e.currentTarget, [...marks, { kind: 'stroke', color, points: drawing.current }]);
            }}
            onPointerUp={() => {
              const points = drawing.current;
              drawing.current = null;
              if (points && points.length > 1) setMarks((m) => [...m, { kind: 'stroke', color, points }]);
            }}
          />
          {editingPin && (
            <div style={{ ...css.pinNote, left: editingPin.pin.x + PIN_R + 4, top: editingPin.pin.y - PIN_R }}>
              <input
                autoFocus
                aria-label={`Note for pin ${pins.indexOf(editingPin) + 1}`}
                style={css.input}
                placeholder={`Pin ${pins.indexOf(editingPin) + 1}: what is wrong here? (Enter)`}
                defaultValue={editingPin.pin.note}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== 'Escape') return;
                  const text = e.currentTarget.value;
                  setMarks((m) => m.map((x, i) => (i === editing && x.kind === 'pin' ? { ...x, pin: { ...x.pin, note: text } } : x)));
                  setEditing(null);
                }}
              />
            </div>
          )}
        </div>
        <div style={css.bar}>
          <ui.Button aria-label="Previous frame" onClick={() => go(frame - 1)}>
            ◀
          </ui.Button>
          <input type="range" aria-label="Frame" style={css.slider} min={0} max={count - 1} value={frame} onChange={(e) => go(Number(e.currentTarget.value))} />
          <ui.Button aria-label="Next frame" onClick={() => go(frame + 1)}>
            ▶
          </ui.Button>
          <span style={css.count}>
            {frame} / {count - 1}
          </span>
          {marked.length > 0 && <span style={css.hint}>marked: {marked.join(', ')}</span>}
        </div>
        <textarea aria-label="Annotation note" style={css.note} placeholder="What should change? (goes to the chat with the marked frames)" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        <span style={css.hint}>{props.label} · ← → frames · ⌘S saves · ⌘A or Esc closes · ⌘Z undoes</span>
      </div>
    );
  };
}
