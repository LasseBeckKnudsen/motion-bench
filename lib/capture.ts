// What ties a captured clip to its video: a sidecar beside the clip, so a comparison finds the frames it came from.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface ClipSource {
  /** The video, relative to the workspace (videos/…). */
  video: string;
  /** The video frame (at `fps`) that is the clip's frame 0: mocap leaves out frames where the body is not all in view. */
  firstFrame: number;
  fps: number;
}

/** A picture for a person or an agent to look at, relative to the workspace. */
export interface Picture {
  label: string;
  image: string;
}

export const sourceFile = (clip: string) => clip.replace(/\.anim3d\.json$/, '.source.json');

export function readSource(project: string, clip: string): ClipSource | null {
  const f = join(project, sourceFile(clip));
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as ClipSource) : null;
}

/** `count` frames from the first to the last, evenly apart. */
export function spreadFrames(length: number, count: number): number[] {
  const last = Math.max(0, length - 1);
  return [...new Set(Array.from({ length: count }, (_, i) => Math.round((last * i) / Math.max(1, count - 1))))];
}
