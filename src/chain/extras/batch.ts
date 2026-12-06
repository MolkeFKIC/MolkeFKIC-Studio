// TV Chain extra: batch and watch folder. Every picture, video and capture folder in a folder goes through one look
// into an output folder; with Watch on, new files are picked up as they arrive (once their size stops changing, so
// a file still being copied isn't read half-written). Nothing about the look changes: each file is rendered exactly
// as the TV CHAIN tab would render it, and gets its own Run Log.
import { Pool, Clip, videoClip, captureClip, rateChoices, renderClip, Container, OutSize, OutMotion } from '../media';
import { bridge } from '../../desktop/bridge';
import { readExr, LinearImage } from '../exr';
import { srgbDecode } from '../display';
import { ChainSettings } from '../settings';
import type { Spec } from '../spec';
import type { RenderExtras } from '../engine';
import { Entry, ItemKind, kindOf } from './batchlogic';
export { kindOf, Watcher } from './batchlogic';

interface FilesBridge { browse(dir: string): Promise<{ dir: string; entries: Entry[] }> }
const files = (): FilesBridge | null => (bridge as unknown as { files?: FilesBridge } | null)?.files ?? null;

export interface BatchItem { name: string; path: string; kind: ItemKind; state: 'waiting' | 'working' | 'done' | 'failed' | 'skipped'; note: string; out?: string }
export interface BatchOptions {
  input: string; output: string; settings: ChainSettings; lookName: string; spec: Spec; encoders: string[]; gpu: boolean;
  container: Container; size: OutSize; motion: OutMotion; sound: boolean;
  x?: (frame: number) => RenderExtras | undefined;
}

const base = (name: string) => name.replace(/\.[^.]+$/, '');
const sep = (p: string) => (p.includes('\\') ? '\\' : '/');

/** What's in the folder now (entries the batch can do). */
export async function scan(dir: string): Promise<Entry[]> {
  const f = files();
  if (!f) throw new Error('Batch needs the desktop app.');
  return (await f.browse(dir)).entries.filter((e) => kindOf(e));
}

/** A still picture file -> linear light (PNG / JPEG: sRGB decoded; EXR: as it is). */
async function readStill(path: string, kind: ItemKind): Promise<LinearImage> {
  const bytes = await bridge!.readFile(path);
  if (kind === 'exr') return readExr(bytes.slice().buffer as ArrayBuffer, path);
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
  const scale = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d')!;
  g.drawImage(bmp, 0, 0, w, h); bmp.close();
  const d = g.getImageData(0, 0, w, h).data;
  const lut = Float32Array.from({ length: 256 }, (_, i) => srgbDecode(i));
  const r = new Float32Array(w * h), gg = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) { r[i] = lut[d[j]]; gg[i] = lut[d[j + 1]]; b[i] = lut[d[j + 2]]; }
  return { width: w, height: h, r, g: gg, b, source: path, hdr: false };
}

/** Run one item. Returns the file written. */
export async function runItem(it: BatchItem, o: BatchOptions, onProgress: (msg: string) => void, cancelled: () => boolean): Promise<string> {
  const S = sep(o.output), stem = `${o.output}${S}${base(it.name)}_tvchain`;
  const t0 = performance.now();
  let log: unknown;
  let out: string;
  if (it.kind === 'picture' || it.kind === 'exr') {
    const img = await readStill(it.path, it.kind);
    const pool = new Pool(o.spec, 1);
    try {
      const r = await pool.frame({ type: 'frame', job: 0, frame: 0, settings: o.settings, a: { kind: 'image', img }, want: { rgb8: true }, gpu: o.gpu, x: o.x?.(0) });
      log = r.log;
      const c = new OffscreenCanvas(r.width, r.height);
      c.getContext('2d')!.putImageData(new ImageData(r.rgb8!, r.width, r.height), 0, 0);
      out = `${stem}.png`;
      await bridge!.writeFile(out, new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()));
    } finally { pool.close(); }
  } else {
    let clip: Clip;
    if (it.kind === 'video') {
      const p = await bridge!.probe(it.path);
      clip = await videoClip(it.path, p, rateChoices(p)[0].mode, 'interlaced');
    } else {
      const names = (await bridge!.listFolder(it.path)).sort();
      const frames = names.filter((n) => /^frame_\d+\.exr$/i.test(n)).map((n) => `${it.path}${sep(it.path)}${n}`);
      let meta: Record<string, unknown> | null = null;
      if (names.includes('capture.json')) try { meta = JSON.parse(new TextDecoder().decode(await bridge!.readFile(`${it.path}${sep(it.path)}capture.json`))); } catch { /* frames still work */ }
      clip = captureClip(it.name, frames, meta);
    }
    out = `${stem}.${o.container}`;
    const frames = Math.max(1, Math.floor(clip.fields / 2));
    const r = await renderClip(clip, o.settings, { from: 0, to: frames }, { kind: 'video', file: out, container: o.container, size: o.size, motion: o.motion, sound: o.sound && !!clip.audio },
      o.spec, o.encoders, (p) => onProgress(`${p.done} / ${p.total} frames, about ${Math.round(p.eta)} s left`), cancelled, o.gpu, o.x);
    log = r.log;
  }
  const runLog = { ...(log as object ?? {}), batch: { input: it.path, output: out, look: o.lookName, seconds: (performance.now() - t0) / 1000, cancelled: cancelled() } };
  await bridge!.writeFile(`${stem}_runlog.json`, new TextEncoder().encode(JSON.stringify(runLog, null, 1)));
  return out;
}
