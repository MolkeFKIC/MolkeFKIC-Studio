// DVE "Modern extras" (3 Dec 2026): the engine's door to the graphics-card renderer for the modern transitions
// (src/dve/glx.ts). Kept apart so the period engine never loads WebGL: a browser or worker that wants the modern
// family calls installGlx() once; anywhere else (the node golden checks) a modern effect says so plainly.
import type { DvePreset } from './types';
import type { KeyPlanes } from '../chain/extras/caption';
import type { Planes } from '../chain/planes';

export type Pic = Planes & { a?: Float32Array };
type GlxFn = (preset: DvePreset, t: number, a: Pic, b: Pic | null) => KeyPlanes;
let impl: GlxFn | null = null;
export function setGlx(fn: GlxFn) { impl = fn; }
export function glxFrame(preset: DvePreset, t: number, a: Pic, b: Pic | null): KeyPlanes {
  if (!impl) throw new Error('Modern extras are drawn by the graphics card (WebGL 2), which is not available here');
  return impl(preset, t, a, b);
}
