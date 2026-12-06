// DVE library thumbnails (3 Dec 2026): each effect drawn small on the brand test pictures by its own worker, so the
// monitor's worker is never held up. A still (the middle of the effect) for every effect you can see in the list,
// and a short loop (12 frames) when you hover. Made once a session and kept in memory. Interface only: the engine
// draws them exactly as it draws everything else.
import type { DvePreset } from './types';
import type { ToWorker, FromWorker } from './worker';
import DveWorker from './worker?worker&inline';
import { testPictures } from './testpics';
import type { KeyPlanes } from '../chain/extras/caption';
import { modernInfo } from './library';

export const TW = 128, TH = 96;      // thumbnail size on screen (4:3)
const RW = 384, RH = 288;            // drawn at 3x, then scaled down smoothly
const LOOP = 12;

type Want = { key: string; preset: DvePreset; frame: number; frames: number; res: (b: ImageBitmap) => void };
let worker: Worker | null = null;
const queue: Want[] = [];
let busy: Want | null = null, jobNo = 1;
const stills = new Map<string, Promise<ImageBitmap>>();
const loops = new Map<string, Promise<ImageBitmap[]>>();

function start() {
  if (worker) return worker;
  worker = new DveWorker();
  const tp = testPictures(true);
  const key = (p: { w: number; h: number; r: Float32Array; g: Float32Array; b: Float32Array }): KeyPlanes => ({ ...p, a: new Float32Array(p.w * p.h).fill(1) });
  worker.postMessage({ type: 'pics', a: key(tp.a), b: key(tp.b) } as ToWorker);
  worker.onmessage = async (e: MessageEvent<FromWorker>) => {
    const m = e.data, w = busy; busy = null;
    if (w && m.type === 'frame') {
      try { w.res(await createImageBitmap(new ImageData(new Uint8ClampedArray(m.rgba.buffer as ArrayBuffer), m.w, m.h), { resizeWidth: TW, resizeHeight: TH, resizeQuality: 'high' })); }
      catch { /* a failed thumbnail stays blank */ }
    }
    next();
  };
  return worker;
}
function next() {
  if (busy || !queue.length) return;
  busy = queue.pop()!; // newest first: what you just scrolled to or hovered
  start().postMessage({ type: 'frame', job: jobNo++, preset: busy.preset, frame: busy.frame, frames: busy.frames, interlaced: false, reverse: false, w: RW, h: RH } as ToWorker);
}
function ask(key: string, preset: DvePreset, frame: number, frames: number) {
  return new Promise<ImageBitmap>((res) => { queue.push({ key, preset, frame, frames, res }); next(); });
}

/** The still for an effect (its middle moment). */
export function still(p: DvePreset): Promise<ImageBitmap> {
  let s = stills.get(p.id);
  // a modern extra shows the moment its author picked as the one that tells it apart
  if (!s) { s = ask(p.id, p, p.glx ? Math.round((modernInfo(p.glx.name)?.preview ?? 0.5) * 10) : 5, 11); stills.set(p.id, s); }
  return s;
}
/** A short loop of the effect (12 frames from start to end). */
export function loopOf(p: DvePreset): Promise<ImageBitmap[]> {
  let l = loops.get(p.id);
  if (!l) { l = Promise.all(Array.from({ length: LOOP }, (_, f) => ask(`${p.id}#${f}`, p, f, LOOP))); loops.set(p.id, l); }
  return l;
}
/** Drop anything still waiting (the list was filtered and those items are gone). */
export function clearQueue() {
  for (const w of queue) { const id = w.key.split('#')[0]; if (w.key === id) stills.delete(id); else loops.delete(id); }
  queue.length = 0;
}

/** Paint a thumbnail onto a small canvas over the see-through chequer. */
export function paintThumb(c: HTMLCanvasElement, b: ImageBitmap | null) {
  const g = c.getContext('2d')!;
  for (let y = 0; y < c.height; y += 8) for (let x = 0; x < c.width; x += 8) { g.fillStyle = ((x + y) / 8) % 2 ? '#5a5a5a' : '#7a7a7a'; g.fillRect(x, y, 8, 8); }
  if (b) g.drawImage(b, 0, 0, c.width, c.height);
}
