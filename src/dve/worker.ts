// DVE tab: the engine in a worker, so the controls stay smooth while frames are drawn.
import { renderFrame, toRgba } from './engine';
import type { DvePreset } from './types';
import type { KeyPlanes } from '../chain/extras/caption';
import { installGlx } from './glx';

installGlx(); // the Modern extras (graphics card), when this computer has WebGL 2

export type ToWorker =
  | { type: 'pics'; a: KeyPlanes; b: KeyPlanes | null }
  | { type: 'frame'; job: number; preset: DvePreset; frame: number; frames: number; interlaced: boolean; reverse: boolean; w: number; h: number };
export type FromWorker =
  | { type: 'frame'; job: number; frame: number; rgba: Uint8ClampedArray; w: number; h: number; ms: number }
  | { type: 'error'; job: number; message: string };

let A: KeyPlanes | null = null, B: KeyPlanes | null = null;
self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'pics') { A = m.a; B = m.b; return; }
  try {
    const t0 = performance.now();
    const o = renderFrame(m.preset, m.frame, m.frames, A!, B, m.interlaced, m.reverse);
    const rgba = toRgba(o, m.w, m.h);
    (self as unknown as Worker).postMessage({ type: 'frame', job: m.job, frame: m.frame, rgba, w: m.w, h: m.h, ms: performance.now() - t0 } as FromWorker, [rgba.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ type: 'error', job: m.job, message: (err as Error).message } as FromWorker);
  }
};
