// TV Chain: the engine runs here, off the main thread. The app starts one worker per spare processor core; a
// still uses one, a video render hands frames to all of them.
import { SpecTable, Spec } from './spec';
import { render, Source, RenderExtras, MixSource } from './engine';
import { barsTest } from './measure';
import { colourBars, testCard } from './signals';
import { readExr, writeExr, LinearImage } from './exr';
import { Field, materialise, materialiseMix } from './frames';
import { StageCache } from './cache';
import { ChainSettings } from './settings';
import { toRgb8, toRgb16 } from './display';
import { installGlx } from '../dve/glx';

installGlx(); // DVE Modern extras used in EDIT clips are drawn by the graphics card
import { waveform, vectorscope, Scope } from './scopes';
import { GpuPal } from './gpu';
import { unityModel, UnityLook } from './unitymodel';
import { toFrame } from './camera';
import { sceneView } from './display';
import type { Planes } from './planes';
import { clearPalFilters } from './pal';
import { clearTapeFilters } from './tape';

export type Want = { rgb8?: boolean; rgb24?: boolean; rgb16?: boolean; exr?: boolean };
export type ToWorker =
  | { type: 'spec'; spec: Spec }
  | { type: 'perf'; cacheMB: number; clear?: boolean }
  | { type: 'exr'; id: number; name: string; buf: ArrayBuffer; meta?: Record<string, unknown> }
  | { type: 'image'; id: number; img: LinearImage; img2?: LinearImage; meta?: Record<string, unknown> }
  /** a video or capture frame as its raw fields, unpacked here (the same `materialise` as 'frame') so the app never waits on it */
  | { type: 'fields'; id: number; a: Field; b?: Field; meta?: Record<string, unknown> }
  | { type: 'signal'; id: number; name: 'bars100' | 'bars75' | 'testcard' }
  /** an extra's own signal-generator picture (start-up item, teletext page...), R'G'B' on the 601 grid */
  | { type: 'custom'; id: number; title: string; rgb: Planes }
  /** one frame of a signal-generator sequence (extras), rendered like 'frame' */
  | { type: 'sigframe'; job: number; frame: number; settings: ChainSettings; title: string; rgb: Planes; want: Want; gpu: boolean; x?: RenderExtras; timing?: boolean }
  /** one frame of an edit (EDIT tab): the vision mixer's sources and keys, rendered like 'frame' */
  | { type: 'mixframe'; job: number; frame: number; settings: ChainSettings; src: MixSource; want: Want; gpu: boolean; before?: boolean; x?: RenderExtras }
  | { type: 'render'; job: number; id: number; settings: ChainSettings; scopes: boolean; gpu: boolean; x?: RenderExtras }
  | { type: 'frame'; job: number; frame: number; settings: ChainSettings; a: Field; b?: Field; want: Want; gpu: boolean; meta?: Record<string, unknown>; x?: RenderExtras; timing?: boolean }
  | { type: 'bars'; job: number }
  | { type: 'unity'; job: number; id: number; look: UnityLook; lut: { n: number; table: Float32Array } | null; settings: ChainSettings };

export type FromWorker =
  | { type: 'loaded'; id: number; width: number; height: number; hdr: boolean; peak: number; median: number }
  | { type: 'progress'; job: number; msg: string }
  | { type: 'done'; job: number; before: ImageData; after: ImageData; log: unknown; wave?: Scope; vector?: Scope }
  | { type: 'frameDone'; job: number; frame: number; rgb8?: Uint8ClampedArray; rgb24?: Uint8Array; rgb16?: Uint16Array;
      exr?: Uint8Array; width: number; height: number; log: unknown; before8?: Uint8ClampedArray; timing?: Record<string, number> }
  | { type: 'bars'; job: number; result: ReturnType<typeof barsTest> }
  | { type: 'unity'; job: number; image: ImageData; notes: string[]; stages: string[]; seconds: number }
  | { type: 'error'; job?: number; id?: number; message: string };

let spec: SpecTable | null = null;
// the graphics card, found the first time a render asks for it (null: none usable, so the processor does it all)
let card: Promise<GpuPal | null> | null = null;
const gpuFor = async (want: boolean) => {
  if (!want) return null;
  card ??= GpuPal.create();
  const g = await card;
  if (g?.lost) { card = GpuPal.create(); return card; }
  return g;
};
const sources = new Map<number, Source>();
// the preview's stage cache: moving one control re-runs only the stages that read it (bit-identical, see cache.ts)
const stageCache = new StageCache(512 * 2 ** 20);

/** Milliseconds per stage, from the engine's own progress messages (the speed test). */
function stageTimer() {
  const ms: Record<string, number> = {};
  let last = performance.now(), name = 'reading the field';
  return {
    ms,
    mark(next: string) { const now = performance.now(); ms[name] = (ms[name] ?? 0) + now - last; last = now; name = next; },
  };
}
const post = (m: FromWorker, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

function stats(img: LinearImage) {
  // brightest value and median luminance (for the exposure hint)
  const n = img.r.length, step = Math.max(1, Math.floor(n / 50000)), ys: number[] = [];
  let peak = 0;
  for (let i = 0; i < n; i += step) {
    const y = 0.2126 * img.r[i] + 0.7152 * img.g[i] + 0.0722 * img.b[i];
    ys.push(y); if (y > peak) peak = y;
  }
  ys.sort((a, b) => a - b);
  return { peak, median: ys[ys.length >> 1] ?? 0 };
}

// messages are handled strictly in order (reading an EXR is asynchronous, and a render must wait for it)
let queue: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<ToWorker>) => { queue = queue.then(() => handle(e.data)); };

async function handle(m: ToWorker) {
  try {
    // a changed spec table (the editor): every kept stage result was made from the old numbers
    if (m.type === 'spec') { if (spec) { clearPalFilters(); clearTapeFilters(); } stageCache.clear(); spec = new SpecTable(m.spec); return; }
    if (m.type === 'perf') { if (m.clear) stageCache.clear(); stageCache.budget = Math.max(64, m.cacheMB) * 2 ** 20; stageCache.trim(); return; }
    if (m.type === 'exr' || m.type === 'image' || m.type === 'fields') {
      const img = m.type === 'exr' ? await readExr(m.buf, m.name) : m.type === 'fields' ? await materialise(m.a) : m.img;
      const img2 = m.type === 'image' ? m.img2 : m.type === 'fields' && m.b ? await materialise(m.b) : undefined;
      sources.clear(); stageCache.clear(); // one still at a time per worker
      sources.set(m.id, { kind: 'linear', img, img2, meta: m.meta });
      post({ type: 'loaded', id: m.id, width: img.width, height: img.height, hdr: img.hdr, ...stats(img) });
      return;
    }
    if (m.type === 'signal') {
      const rgb = m.name === 'testcard' ? testCard() : colourBars(m.name === 'bars75' ? 75 : 100);
      const title = { bars100: 'colour bars 100/0/100/0', bars75: 'colour bars 100/0/75/0', testcard: 'test card' }[m.name];
      sources.clear(); stageCache.clear();
      sources.set(m.id, { kind: 'signal', name: title, rgb });
      post({ type: 'loaded', id: m.id, width: 720, height: 576, hdr: false, peak: 1, median: 0.5 });
      return;
    }
    if (m.type === 'custom') {
      sources.clear(); stageCache.clear();
      sources.set(m.id, { kind: 'signal', name: m.title, rgb: m.rgb });
      post({ type: 'loaded', id: m.id, width: 720, height: 576, hdr: false, peak: 1, median: 0.5 });
      return;
    }
    if (!spec) throw new Error('The TV Chain spec table has not loaded.');
    if (m.type === 'render') {
      const src = sources.get(m.id);
      if (!src) throw new Error('That picture is no longer loaded. Open it again.');
      const r = await stageCache.render(src, m.settings, spec, (msg) => post({ type: 'progress', job: m.job, msg }), { gpu: await gpuFor(m.gpu), x: m.x });
      const b8 = toRgb8(r.before), a8 = toRgb8(r.after);
      const before = new ImageData(b8.data, b8.width, b8.height);
      const after = new ImageData(a8.data, a8.width, a8.height);
      const wave = m.scopes ? waveform(r.signal) : undefined, vector = m.scopes ? vectorscope(r.signal) : undefined;
      const t: Transferable[] = [before.data.buffer, after.data.buffer];
      if (wave && vector) t.push(wave.data.buffer as ArrayBuffer, vector.data.buffer as ArrayBuffer);
      post({ type: 'done', job: m.job, before, after, log: r.log, wave, vector }, t);
    } else if (m.type === 'frame' || m.type === 'sigframe' || m.type === 'mixframe') {
      // a field arrives as it came from the file; it becomes a picture here, on this worker's core
      const tm = 'timing' in m && m.timing ? stageTimer() : null;
      const src: Source = m.type === 'frame'
        ? { kind: 'linear', img: await materialise(m.a), img2: m.b ? await materialise(m.b) : undefined, meta: m.meta }
        : m.type === 'mixframe' ? await materialiseMix(m.src) : { kind: 'signal', name: m.title, rgb: m.rgb };
      const r = await render(src, m.settings, spec, (msg) => tm?.mark(msg), { frame: m.frame, gpu: await gpuFor(m.gpu), x: m.x });
      tm?.mark('packing the output');
      const out: FromWorker = { type: 'frameDone', job: m.job, frame: m.frame, width: r.after.w, height: r.after.h, log: m.frame === 0 || m.type === 'mixframe' ? r.log : null };
      const t: Transferable[] = [];
      if (m.type === 'mixframe' && m.before) { out.before8 = toRgb8(r.before).data; t.push(out.before8.buffer as ArrayBuffer); }
      if (m.want.rgb8) { out.rgb8 = toRgb8(r.after).data; t.push(out.rgb8.buffer as ArrayBuffer); }
      if (m.want.rgb24) {
        // packed R G B for the encoder: the same bytes as the 8-bit picture, without its alpha
        const v = toRgb8(r.after).data, n = r.after.w * r.after.h, rgb = new Uint8Array(n * 3);
        for (let i = 0, j = 0; i < n; i++, j += 4) { rgb[i * 3] = v[j]; rgb[i * 3 + 1] = v[j + 1]; rgb[i * 3 + 2] = v[j + 2]; }
        out.rgb24 = rgb; t.push(rgb.buffer as ArrayBuffer);
      }
      if (m.want.rgb16) { out.rgb16 = toRgb16(r.after); t.push(out.rgb16.buffer as ArrayBuffer); }
      if (m.want.exr) { out.exr = await writeExr({ width: r.after.w, height: r.after.h, r: r.after.r, g: r.after.g, b: r.after.b, source: '', hdr: true }); t.push(out.exr.buffer as ArrayBuffer); }
      if (tm) { tm.mark(''); out.timing = tm.ms; }
      post(out, t);
    } else if (m.type === 'bars') {
      post({ type: 'bars', job: m.job, result: barsTest(spec) });
    } else if (m.type === 'unity') {
      // the game's look on the same capture, framed and cropped exactly like the chain's pictures so they line up
      const src = sources.get(m.id);
      if (!src) throw new Error('That picture is no longer loaded. Open it again.');
      if (src.kind !== 'linear') throw new Error('The Unity model needs a capture or a picture (scene light), not a test signal.');
      const t0 = Date.now();
      const r = unityModel(src.img, m.look, m.lut);
      const v = toRgb8(sceneView(toFrame(r.out, { ...m.settings, exposureEV: 0 }), m.settings.on.M ? m.settings.M.overscan : 0));
      const image = new ImageData(v.data, v.width, v.height);
      post({ type: 'unity', job: m.job, image, notes: r.notes, stages: r.stages, seconds: (Date.now() - t0) / 1000 }, [image.data.buffer]);
    }
  } catch (err) {
    post({ type: 'error', job: 'job' in m ? m.job : undefined, id: 'id' in m ? m.id : undefined, message: (err as Error).message });
  }
}
