// EDIT mode: a worker for the clean picture's slow parts, so playing never holds up the app:
//  - a game capture's frame (linear light, from the file) made into an 8-bit picture with a plain video gamma;
//  - a DVE frame (the DVE tab's own engine, src/dve/engine.ts) from the layers' pictures, read back from the
//    graphics card. The preview draws one field of it (the export draws both, through the look).
import { materialise, type Field } from '../chain/frames';
import type { LinearImage } from '../chain/exr';
import { renderFrame } from '../dve/engine';
import type { DvePreset } from '../dve/types';

export type ToPreview =
  | { id: number; kind: 'capture'; field?: Field; img?: LinearImage; maxW: number }
  | { id: number; kind: 'dve'; preset: DvePreset; frame: number; frames: number; a: Uint8Array | null; b: Uint8Array | null };
export type FromPreview = { id: number; w?: number; h?: number; rgba?: Uint8Array; error?: string };

const OETF = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1.0993 * Math.pow(x, 0.45) - 0.0993);
const W = 720, H = 576, X0 = 9, PW = 702;

/** premultiplied RGBA, 702 x 576 (the 4:3 picture area), into the DVE's 720 x 576 grid with straight colour and a key */
function pic(d: Uint8Array | null) {
  const n = W * H, p = { w: W, h: H, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) };
  if (!d) return p;
  for (let y = 0; y < H; y++) for (let x = 0; x < PW; x++) {
    const s = (y * PW + x) * 4, i = y * W + x + X0, a = d[s + 3];
    if (!a) continue;
    p.a[i] = a / 255; p.r[i] = d[s] / a; p.g[i] = d[s + 1] / a; p.b[i] = d[s + 2] / a;
  }
  return p;
}

self.onmessage = async (e: MessageEvent<ToPreview>) => {
  const m = e.data;
  const post = (r: FromPreview, t: Transferable[] = []) => (self as unknown as Worker).postMessage(r, t);
  try {
    if (m.kind === 'capture') {
      const img = m.field ? await materialise(m.field) : m.img!;
      const k = Math.min(1, m.maxW / img.width), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
      const out = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) {
        const sy = Math.min(img.height - 1, Math.floor((y + 0.5) / k));
        for (let x = 0; x < w; x++) {
          const i = sy * img.width + Math.min(img.width - 1, Math.floor((x + 0.5) / k)), o = (y * w + x) * 4;
          out[o] = 255 * OETF(img.r[i]); out[o + 1] = 255 * OETF(img.g[i]); out[o + 2] = 255 * OETF(img.b[i]); out[o + 3] = 255;
        }
      }
      return post({ id: m.id, w, h, rgba: out }, [out.buffer]);
    }
    // the DVE: progressive (one picture for the frame) is enough to see it while cutting
    const a = pic(m.a), b = m.b ? pic(m.b) : null;
    const k = renderFrame(m.preset, m.frame, m.frames, a, b, false);
    const out = new Uint8Array(PW * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < PW; x++) {
      const i = y * W + x + X0, o = (y * PW + x) * 4;
      out[o] = 255 * Math.min(1, Math.max(0, k.r[i])) + 0.5; out[o + 1] = 255 * Math.min(1, Math.max(0, k.g[i])) + 0.5;
      out[o + 2] = 255 * Math.min(1, Math.max(0, k.b[i])) + 0.5; out[o + 3] = 255 * Math.min(1, k.a[i]) + 0.5;
    }
    post({ id: m.id, w: PW, h: H, rgba: out }, [out.buffer]);
  } catch (err) { post({ id: m.id, error: (err as Error).message }); }
};
