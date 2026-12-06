// TV Chain: a field as it arrives from a file, before it is a picture. Videos come from FFmpeg as 16-bit RGB and
// capture folders as EXR files; turning them into linear light is real work (an EXR takes most of a second), so an
// export hands the raw field to an engine worker and the worker does it there, on its own core, with exactly the same
// code the app used to run on its main thread.
import { LinearImage, readExr } from './exr';
import { srgbDecode } from './display';
import type { MixSource } from './engine';

export type Field =
  | { kind: 'image'; img: LinearImage }
  | { kind: 'video'; buf: Uint8Array; width: number; height: number; transfer: string; name: string }
  | { kind: 'exr'; buf: ArrayBuffer; name: string };

const luts = new Map<string, Float32Array>();
/** 16-bit code -> linear light for a video's transfer (worked out once per transfer, the same values every time). */
function lutFor(transfer: string) {
  const srgb = transfer === 'iec61966-2-1';
  let lut = luts.get(srgb ? 'srgb' : 'video');
  if (!lut) {
    lut = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) lut[i] = srgb ? srgbDecode(i / 257) : Math.pow(i / 65535, 2.4); // BT.1886 for video
    luts.set(srgb ? 'srgb' : 'video', lut);
  }
  return lut;
}

/** Video or photo values (Rec. 709 / sRGB display-referred, rgb48le) -> linear light. */
export function toLinear(buf: Uint8Array, w: number, h: number, transfer: string, name: string): LinearImage {
  const n = w * h, r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  const lut = lutFor(transfer);
  const v = new Uint16Array(buf.buffer, buf.byteOffset, n * 3);
  for (let i = 0, j = 0; i < n; i++, j += 3) { r[i] = lut[v[j]]; g[i] = lut[v[j + 1]]; b[i] = lut[v[j + 2]]; }
  return { width: w, height: h, r, g, b, source: name, hdr: false };
}

/** The field as linear light. */
export async function materialise(f: Field): Promise<LinearImage> {
  if (f.kind === 'image') return f.img;
  if (f.kind === 'video') return toLinear(f.buf, f.width, f.height, f.transfer, f.name);
  return readExr(f.buf, f.name);
}

/** The buffers a field can hand to a worker without copying. */
export function transferables(f: Field): Transferable[] {
  if (f.kind === 'image') return [f.img.r.buffer, f.img.g.buffer, f.img.b.buffer] as Transferable[];
  return [(f.kind === 'video' ? f.buf.buffer : f.buf) as Transferable];
}

/** An edit's mix as it travels to an engine worker: a video or capture layer may be its raw fields
 *  (`{ kind: 'field', a, b }`), unpacked on the worker into exactly the picture the app would have made. */
type WireLayer = { src: { kind: string; a?: Field; b?: Field } };
export async function materialiseMix(src: MixSource): Promise<MixSource> {
  const layers = await Promise.all(src.layers.map(async (l) => {
    const w = l.src as unknown as WireLayer['src'];
    if (w.kind !== 'field') return l;
    const img = await materialise(w.a!), img2 = w.b ? await materialise(w.b) : undefined;
    return { ...l, src: { kind: 'linear' as const, img, img2 } };
  }));
  return { ...src, layers };
}
/** The raw field buffers in an edit's mix, to hand over without copying (each buffer once). */
export function mixTransferables(src: MixSource): Transferable[] {
  const t = new Set<Transferable>();
  for (const l of src.layers) {
    const w = l.src as unknown as WireLayer['src'];
    if (w.kind !== 'field') continue;
    for (const f of [w.a, w.b]) if (f) for (const x of transferables(f)) t.add(x);
  }
  return [...t];
}
