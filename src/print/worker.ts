// PRINT LAB: the engine runs here, off the main thread, so the sliders stay smooth.
import { Img, fromRgba, toRgba } from './image';
import { render, PrintSettings } from './engine';

export type ToWorker =
  | { type: 'load'; id: number; rgba: Uint8ClampedArray; w: number; h: number; linear?: { r: Float32Array; g: Float32Array; b: Float32Array } }
  | { type: 'render'; job: number; id: number; settings: PrintSettings };
export type FromWorker =
  | { type: 'done'; job: number; rgba: Uint8ClampedArray; w: number; h: number; notes: string[]; mm: [number, number]; ms: number }
  | { type: 'error'; job: number; message: string };

const pics = new Map<number, Img>();
const post = (m: FromWorker, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'load') {
    pics.clear();
    pics.set(m.id, m.linear ? { w: m.w, h: m.h, ...m.linear } : fromRgba(m.rgba, m.w, m.h));
    return;
  }
  try {
    const src = pics.get(m.id);
    if (!src) throw new Error('No picture loaded.');
    const t0 = performance.now();
    const r = render(src, m.settings);
    const rgba = toRgba(r.img);
    post({ type: 'done', job: m.job, rgba, w: r.img.w, h: r.img.h, notes: r.notes, mm: r.mm, ms: performance.now() - t0 }, [rgba.buffer]);
  } catch (err) {
    post({ type: 'error', job: m.job, message: String((err as Error)?.message ?? err) });
  }
};
