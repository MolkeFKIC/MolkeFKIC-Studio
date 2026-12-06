// TV Chain: clips (videos and capture folders), how their frames become PAL fields, and rendering them out
// through FFmpeg (desktop app only) on a pool of engine workers.
import { LinearImage } from './exr';
import { ChainSettings } from './settings';
import { Field, materialise, transferables, mixTransferables } from './frames';
import { srgbDecode } from './display';
import { currentPerf } from './perf';
import { SpecTable, type Spec } from './spec';
import { TubeMemory } from './temporal';
import type { ToWorker, FromWorker, Want } from './worker';
import type { RenderExtras } from './engine';
import { Aperture, SYSTEM_M, momentsPerSecond, temporalTaps, mix16, lumaLowPass, linesTo } from './extras/convert';
import ChainWorker from './worker?worker&inline';

import { bridge, type Probe } from '../desktop/bridge';

// ---------- clips ----------
export type Motion = 'interlaced' | 'progressive';
export type RateMode = 'native' | 'speedup' | 'blend' | 'convert' | 'convert-nearest';  // convert: extras/convert.ts

/** A source of moving pictures: `fields` is how many 50 Hz fields it gives; field(k) is the picture at field k. */
export interface Clip {
  kind: 'video' | 'capture';
  name: string;
  fields: number;                 // 50 Hz fields available
  interlacedSource: boolean;      // true when consecutive fields are different moments
  describe: string;
  audio?: { file: string; af?: string; speed: number }; // speed: source seconds per output second
  meta?: Record<string, unknown>;
  /** read fields in order from `from`; call next() until it returns null */
  reader(from: number, count: number): Promise<{ next(): Promise<LinearImage | null>; close(): void }>;
  /** the same fields as they come from the file (an export turns them into pictures on the engine workers); a field
   *  that is used twice (both fields of a progressive frame) is the same object both times */
  rawFields(from: number, count: number): Promise<{ next(): Promise<Field | null>; close(): void }>;
}

/** A clip's fields as linear pictures (the preview), keeping "the same field" the same picture. */
async function pictures(c: Pick<Clip, 'rawFields'>, from: number, count: number) {
  const rd = await c.rawFields(from, count);
  let last: { f: Field; img: LinearImage } | null = null;
  return {
    async next() {
      const f = await rd.next();
      if (!f) return null;
      if (!last || last.f !== f) last = { f, img: await materialise(f) };
      return last.img;
    },
    close() { rd.close(); },
  };
}

/** Reads `ahead` items ahead of the one asked for, so the next ones are already on their way while this one is used
 *  (reading in order, exactly as before: only the waiting overlaps). */
function readAhead<T>(read: () => Promise<T | null>, ahead: number) {
  const q: Promise<T | null>[] = [];
  let ended = false;
  const ask = () => { const p = read(); q.push(p); p.then((v) => { if (v === null) ended = true; }, () => { ended = true; }); };
  return {
    next(): Promise<T | null> {
      if (!q.length) { if (ended) return Promise.resolve(null); ask(); }
      const p = q.shift()!;
      while (!ended && q.length < ahead) ask();
      return p;
    },
  };
}

/** A photo or screenshot (PNG, JPEG...) as linear light, read at up to `maxSide` pixels on the long side (a
 *  702-sample picture needs no more than 2048; more when zoomed in). Shared by the TV CHAIN and EDIT tabs so the
 *  same file always gives the same picture. */
export async function stillToLinear(f: Blob, name: string, maxSide = 2048): Promise<{ img: LinearImage; fullW: number; fullH: number }> {
  const bmp = await createImageBitmap(f);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const c = new OffscreenCanvas(w, h); const cg = c.getContext('2d')!;
  const fullW = bmp.width, fullH = bmp.height;
  cg.drawImage(bmp, 0, 0, w, h); bmp.close(); // a closed bitmap reads as 0 x 0, so its size is kept first
  const d = cg.getImageData(0, 0, w, h).data;
  const lut = Float32Array.from({ length: 256 }, (_, i) => srgbDecode(i));
  const r = new Float32Array(w * h), gg = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) { r[i] = lut[d[j]]; gg[i] = lut[d[j + 1]]; b[i] = lut[d[j + 2]]; }
  return { img: { width: w, height: h, r, g: gg, b, source: name, hdr: false }, fullW, fullH };
}

/** How a video's frame rate becomes 50 Hz fields (the choices a PAL station had). */
export function rateChoices(p: Probe): { mode: RateMode; label: string }[] {
  const f = p.fps;
  if (Math.abs(f - 50) < 0.2 || Math.abs(f - 25) < 0.2) return [{ mode: 'native', label: `${+f.toFixed(3)} fps: fits PAL as it is` }];
  if (Math.abs(f - 24) < 0.2 || Math.abs(f - 23.976) < 0.05) return [
    { mode: 'speedup', label: '24 fps film: run at 25 (4 % fast, sound pitched up, as PAL telecine did)' },
    { mode: 'blend', label: '24 fps: standards-convert to 50 fields (blended)' }];
  return [{ mode: 'blend', label: `${+f.toFixed(3)} fps: standards-convert to 50 fields (blended, like an imported US programme)` },
    // M6 extra: a 525/60 converter of the period, beside the blend above (which is unchanged)
    { mode: 'convert', label: `${+f.toFixed(3)} fps as a 525-line US programme: converter, 2 fields x 2 lines (smooth)` },
    { mode: 'convert-nearest', label: `${+f.toFixed(3)} fps as a 525-line US programme: converter, drop and repeat (judder)` }];
}

/** The FFmpeg picture filter that turns a video into 50 Hz fields (or 25 Hz frames), plus its sound filter. */
export function videoPlan(p: Probe, rate: RateMode, motion: Motion, maxLines = 1080) {
  const dispW = p.width * (p.sar || 1);
  const k = Math.min(1, maxLines / p.height);             // the chain only needs 576 lines; 1080 is plenty (more when zoomed in)
  const w = Math.max(2, Math.round(dispW * k / 2) * 2), h = Math.max(2, Math.round(p.height * k / 2) * 2);
  const vf: string[] = [];
  const interlacedFile = /^(tt|bb|tb|bt)$/.test(p.fieldOrder);
  let perField = false, af: string | undefined;
  if (rate === 'speedup') {
    vf.push(`setpts=PTS*${p.fps}/25`, 'fps=25');
    af = `asetrate=${p.sampleRate}*25/${+p.fps.toFixed(6)},aresample=${p.sampleRate}`;
  } else if (rate === 'blend') {
    vf.push('framerate=fps=50'); perField = true;
  } else if (Math.abs(p.fps - 50) < 0.2) {
    perField = true;
  } else if (interlacedFile) {
    vf.push('bwdif=mode=send_field'); perField = true;   // an interlaced 25 fps file: split into its 50 fields
  }
  if (perField && motion === 'progressive') { vf.push('fps=25'); perField = false; }
  vf.push(`scale=${w}:${h}:flags=lanczos`, 'setsar=1');
  return { vf: vf.join(','), width: w, height: h, fieldsPerFrame: perField ? 1 : 2, af, interlaced: perField };
}

export async function videoClip(file: string, p: Probe, rate: RateMode, motion: Motion, maxLines = 1080): Promise<Clip> {
  if (rate === 'convert' || rate === 'convert-nearest') return convertedClip(file, p, rate === 'convert' ? 'linear' : 'nearest', motion);
  const b = bridge!;
  const plan = videoPlan(p, rate, motion, maxLines);
  const dur = rate === 'speedup' ? p.duration * p.fps / 25 : p.duration;
  const fields = Math.max(1, Math.floor(dur * 50));
  const clip: Clip = {
    kind: 'video', name: file.split(/[\\/]/).pop() || file, fields, interlacedSource: plan.interlaced,
    describe: `${p.width} x ${p.height}${p.sar !== 1 ? ` (pixel shape ${+p.sar.toFixed(3)})` : ''}, ${+p.fps.toFixed(3)} fps${/^(tt|bb|tb|bt)$/.test(p.fieldOrder) ? ' interlaced' : ''}, ${dur.toFixed(1)} s${p.audio ? ', with sound' : ', no sound'}`,
    audio: p.audio ? { file, af: plan.af, speed: rate === 'speedup' ? 25 / p.fps : 1 } : undefined,
    meta: { video: p, rate, motion, filter: plan.vf },
    reader(from, count) { return pictures(clip, from, count); },
    async rawFields(from, count) {
      // decoded frames are fields (50 Hz) or frames (25 Hz, each giving two identical fields)
      const per = plan.fieldsPerFrame;
      const first = Math.floor(from / per);
      const startSec = first / (50 / per) * (rate === 'speedup' ? 25 / p.fps : 1);
      const lenSec = (Math.ceil(count / per) + 2) / (50 / per) * (rate === 'speedup' ? 25 / p.fps : 1);
      const id = await b.decodeOpen({ file, start: startSec, duration: lenSec, vf: plan.vf, width: plan.width, height: plan.height });
      // a few frames are asked for ahead, so FFmpeg keeps decoding while the app hands out the last one
      const raw = readAhead(() => b.decodeRead(id), count > 2 ? 4 : 0);
      let field = first * per, held: Field | null = null;
      return {
        async next() {
          while (true) {
            if (!held || field % per === 0) {
              const buf = await raw.next();
              if (!buf) return null;
              held = { kind: 'video', buf, width: plan.width, height: plan.height, transfer: p.transfer, name: file };
            }
            const f = field++;
            if (f >= from) return held;
          }
        },
        close() { void b.decodeClose(id); },
      };
    },
  };
  return clip;
}

/** M6 extra: a 525/60 video through a period standards converter (extras/convert.ts) into 50 Hz fields. */
function convertedClip(file: string, p: Probe, ap: Aperture, motion: Motion): Clip {
  const b = bridge!, M = SYSTEM_M();
  const interlacedFile = /^(tt|bb|tb|bt)$/.test(p.fieldOrder);
  const R = momentsPerSecond(p.fps, interlacedFile);
  const h = M.lines, w = Math.max(2, Math.round(p.width * (p.sar || 1) * h / p.height / 2) * 2);
  const vf = [...(interlacedFile ? ['bwdif=mode=send_field'] : []), `scale=${w}:${h}:flags=lanczos`, 'setsar=1'].join(',');
  const fields = Math.max(1, Math.floor(p.duration * 50));
  const tOf = (k: number) => (motion === 'progressive' ? k - (k & 1) : k) / 50;
  const clip: Clip = {
    kind: 'video', name: file.split(/[\\/]/).pop() || file, fields, interlacedSource: motion !== 'progressive',
    describe: `${p.width} x ${p.height}, ${+p.fps.toFixed(3)} fps${interlacedFile ? ' interlaced' : ''}, ${p.duration.toFixed(1)} s${p.audio ? ', with sound' : ', no sound'}; as ${h} active lines at ${M.lumaMhz} MHz, converted ${ap === 'linear' ? '2 fields x 2 lines' : 'drop and repeat'}`,
    audio: p.audio ? { file, speed: 1 } : undefined,
    meta: { video: p, rate: ap === 'linear' ? 'convert' : 'convert-nearest', motion, filter: vf, converter: { aperture: ap, sourceMoments: R, lines: h, lumaMhz: M.lumaMhz } },
    reader(from, count) { return pictures(clip, from, count); },
    async rawFields(from, count) {
      const first = temporalTaps(tOf(from), R, ap).a, last = temporalTaps(tOf(from + count - 1), R, ap).b;
      const id = await b.decodeOpen({ file, start: first / R, duration: (last - first + 3) / R, vf, width: w, height: h });
      const got = new Map<number, Uint16Array>();
      let idx = first - 1, ended = false, k = from;
      const pic = async (i: number) => {
        while (!ended && idx < i) {
          const d = await b.decodeRead(id);
          if (!d) { ended = true; break; }
          idx++;
          const v = new Uint16Array(d.buffer, d.byteOffset, w * h * 3);
          lumaLowPass(v, w, h, M.lumaMhz);
          got.set(idx, v);
          for (const key of [...got.keys()]) if (key < i - 1) got.delete(key);
        }
        return got.get(Math.min(i, idx)) ?? null;
      };
      return {
        async next() {
          const t = temporalTaps(tOf(k++), R, ap);
          const A = await pic(t.a);
          if (!A) return null;
          const B = t.b === t.a ? A : (await pic(t.b)) ?? A;
          const out = linesTo(mix16(A, B, t.w), w, h, 576);
          return { kind: 'video', buf: new Uint8Array(out.buffer, out.byteOffset, out.byteLength), width: w, height: 576, transfer: p.transfer, name: file } as Field;
        },
        close() { void b.decodeClose(id); },
      };
    },
  };
  return clip;
}

/** A game capture folder (capture contract v1): EXR frames at 50 or 25 fps. */
export function captureClip(name: string, frames: (File | string)[], meta: Record<string, unknown> | null): Clip {
  const fps = Number((meta?.frames as Record<string, unknown> | undefined)?.fps) || 50;
  const per = fps >= 49 ? 1 : 2;
  const bytes = async (f: File | string) => typeof f === 'string' ? (await bridge!.readFile(f)).slice().buffer as ArrayBuffer : await f.arrayBuffer();
  return {
    kind: 'capture', name, fields: frames.length * per, interlacedSource: per === 1,
    describe: `${frames.length} EXR frames at ${fps} fps (${(frames.length / fps).toFixed(2)} s)`, meta: meta ?? undefined,
    reader(from, count) { return pictures(this, from, count); },
    async rawFields(from, count) {
      let field = from;
      // files are read a few ahead; the EXR itself is unpacked on an engine worker
      let i0 = Math.floor(from / per);
      const end = Math.min(frames.length, Math.floor((from + count + per - 1) / per));
      const files = readAhead(async () => {
        if (i0 >= end) return null;
        const f = frames[i0++];
        return { kind: 'exr', buf: await bytes(f), name: typeof f === 'string' ? f : f.name } as Field;
      }, count > 2 ? 4 : 0);
      let cache: { i: number; f: Field } | null = null;
      return {
        async next() {
          const i = Math.floor(field / per);
          if (i >= frames.length) return null;
          field++;
          if (!cache || cache.i !== i) { const f = await files.next(); if (!f) return null; cache = { i, f }; }
          return cache.f;
        },
        close() { /* */ },
      };
    },
  };
}

// ---------- the engine pool ----------
export class Pool {
  private workers: Worker[] = [];
  private idle: Worker[] = [];
  private waiting: ((w: Worker) => void)[] = [];
  constructor(spec: Spec, size = currentPerf().workers) {
    size = Math.max(1, Math.floor(size));
    for (let i = 0; i < size; i++) {
      const w: Worker = new ChainWorker();
      w.postMessage({ type: 'spec', spec } as ToWorker);
      this.workers.push(w); this.idle.push(w);
    }
  }
  get size() { return this.workers.length; }
  private get(): Promise<Worker> {
    const w = this.idle.pop();
    return w ? Promise.resolve(w) : new Promise((res) => this.waiting.push(res));
  }
  private put(w: Worker) { const n = this.waiting.shift(); if (n) n(w); else this.idle.push(w); }
  async frame(job: Extract<ToWorker, { type: 'frame' | 'sigframe' | 'mixframe' }>): Promise<Extract<FromWorker, { type: 'frameDone' }>> {
    const w = await this.get();
    return new Promise((resolve, reject) => {
      w.onmessage = (e: MessageEvent<FromWorker>) => {
        const m = e.data;
        if (m.type === 'frameDone') { this.put(w); resolve(m); }
        else if (m.type === 'error') { this.put(w); reject(new Error(m.message)); }
      };
      const t: Transferable[] = [];
      if (job.type === 'sigframe') t.push(job.rgb.r.buffer, job.rgb.g.buffer, job.rgb.b.buffer);
      else if (job.type === 'mixframe') t.push(...mixTransferables(job.src)); // raw fields move; stills are copied (used again next frame)
      else {
        t.push(...transferables(job.a));
        if (job.b && job.b !== job.a) t.push(...transferables(job.b));
      }
      w.postMessage(job, t);
    });
  }
  close() { for (const w of this.workers) w.terminate(); this.workers = []; this.idle = []; }
}

// ---------- export ----------
import { VideoExport, SequenceExport, Range, outputArgs } from './export';
export * from './export';

export interface Progress { done: number; total: number; fps: number; eta: number; msg: string }

/** Render frames from..to of a clip through the chain and write them out. Returns the Run Log of frame 0. */
export async function renderClip(clip: Clip, set: ChainSettings, range: Range, out: VideoExport | SequenceExport, spec: Spec,
  encoders: string[], onProgress: (p: Progress) => void, cancelled: () => boolean, gpu = true,
  xAt?: (frame: number) => RenderExtras | undefined): Promise<{ log: unknown; written: string }> {
  const b = bridge!;
  const total = range.to - range.from;
  const pool = new Pool(spec);
  const tube = TubeMemory.wanted(set) ? new TubeMemory(new SpecTable(spec), set) : null;
  const want: Want = out.kind === 'video' ? (outputArgs(out, encoders).pixFmt === 'rgb24' ? { rgb24: true } : { rgb16: true })
    : out.kind === 'png16' ? { rgb16: true } : { exr: true };
  let enc = 0, written = '';
  const W = 768, H = 576;
  if (out.kind === 'video') {
    const o = outputArgs(out, encoders);
    const secs = range.from / 25, dur = total / 25;
    enc = await b.encodeOpen({ file: out.file, width: W, height: H, fps: 25, pixFmt: o.pixFmt, outArgs: o.args,
      audio: out.sound && clip.audio ? { file: clip.audio.file, start: secs * clip.audio.speed, duration: dur * clip.audio.speed, af: clip.audio.af } : undefined });
    written = out.file;
  } else if (out.kind === 'png16') {
    written = `${out.folder}/${out.base}_%06d.png`;
    enc = await b.encodeOpen({ file: written, width: W, height: H, fps: 25, pixFmt: 'rgb48le',
      outArgs: ['-c:v', 'png', '-pix_fmt', 'rgb48be', '-f', 'image2', '-start_number', String(range.from)] });
  } else written = `${out.folder}/${out.base}_######.exr`;

  const reader = await clip.rawFields(range.from * 2, total * 2);
  const t0 = performance.now();
  const results = new Map<number, Extract<FromWorker, { type: 'frameDone' }>>();
  let nextWrite = range.from, log: unknown = null, failure: Error | null = null;
  const inFlight = new Set<Promise<void>>();
  const writeReady = async () => {
    while (results.has(nextWrite)) {
      const r = results.get(nextWrite)!; results.delete(nextWrite);
      if (r.log && !log) log = r.log;
      if (out.kind === 'exr') {
        await b.writeFile(`${out.folder}/${out.base}_${String(nextWrite).padStart(6, '0')}.exr`, r.exr!);
      } else if (r.rgb24) await b.encodeWrite(enc, r.rgb24);
      else await b.encodeWrite(enc, r.rgb16!);
      nextWrite++;
      const done = nextWrite - range.from, secs = (performance.now() - t0) / 1000;
      onProgress({ done, total, fps: done / secs, eta: (total - done) / Math.max(1e-6, done / secs), msg: '' });
    }
  };
  try {
    for (let f = range.from; f < range.to; f++) {
      if (cancelled() || failure) break;
      const a0 = await reader.next();
      if (!a0) break;
      const b0 = clip.interlacedSource ? await reader.next() : null;
      // a tube camera remembers the fields before (lag, comet tails): run them in order here
      let a: Field = a0, bF: Field | null = b0;
      if (tube) {
        const ia = await materialise(a0), ib = b0 ? await materialise(b0) : ia;
        a = { kind: 'image', img: tube.field(ia) }; bF = { kind: 'image', img: tube.field(ib) };
      }
      const job = {
        type: 'frame' as const, job: f, frame: f, settings: set, want, gpu, meta: { clip: clip.meta ?? null, frame: f },
        a, b: bF && bF !== a ? bF : undefined, x: xAt?.(f),
      };
      if (!clip.interlacedSource) await reader.next(); // the second (identical) field of a progressive frame
      const p: Promise<void> = pool.frame(job).then((r) => { results.set(r.frame, r); }).catch((e) => { failure = e; })
        .then(() => writeReady()).catch((e) => { failure = e; }).finally(() => { inFlight.delete(p); });
      inFlight.add(p);
      while (inFlight.size >= pool.size * 2) await Promise.race(inFlight);
    }
    await Promise.all(inFlight);
    await writeReady();
  } finally {
    reader.close(); pool.close();
  }
  if (enc) {
    const r = await b.encodeFinish(enc, cancelled() || !!failure);
    if (!r.ok) throw new Error(r.error || 'FFmpeg could not finish the file.');
  }
  if (failure) throw failure;
  return { log, written };
}

// ---------- speed test ----------
export interface SpeedResult { frames: number; workers: number; seconds: number; fps: number; perFrame: number; stages: [string, number][]; ran: string }

/** Run `frames` frames of the clip from `from` through the chain on every engine worker, exactly as an export does
 *  (reading, unpacking, the tube memory, every stage), but write nothing. Gives frames a second on this machine and
 *  where each frame's time goes. */
export async function speedTest(clip: Clip, set: ChainSettings, from: number, frames: number, spec: Spec, gpu: boolean,
  onProgress: (done: number, total: number) => void, cancelled: () => boolean): Promise<SpeedResult> {
  const pool = new Pool(spec), workers = pool.size;
  const tube = TubeMemory.wanted(set) ? new TubeMemory(new SpecTable(spec), set) : null;
  const total = Math.max(1, Math.min(frames, Math.floor(clip.fields / 2) - from));
  const reader = await clip.rawFields(from * 2, total * 2);
  const sum: Record<string, number> = {};
  let done = 0, ran = '', failure: Error | null = null;
  const inFlight = new Set<Promise<void>>();
  const t0 = performance.now();
  try {
    for (let f = from; f < from + total; f++) {
      if (cancelled() || failure) break;
      const a0 = await reader.next();
      if (!a0) break;
      const b0 = clip.interlacedSource ? await reader.next() : null;
      let a: Field = a0, bF: Field | null = b0;
      if (tube) { const ia = await materialise(a0), ib = b0 ? await materialise(b0) : ia; a = { kind: 'image', img: tube.field(ia) }; bF = { kind: 'image', img: tube.field(ib) }; }
      if (!clip.interlacedSource) await reader.next();
      const p: Promise<void> = pool.frame({ type: 'frame', job: f, frame: f, settings: set, want: {}, gpu, timing: true, a, b: bF && bF !== a ? bF : undefined })
        .then((r) => {
          for (const [k, v] of Object.entries(r.timing ?? {})) sum[k] = (sum[k] ?? 0) + v;
          if (r.log) ran = String((r.log as { ran?: string }).ran ?? '');
          onProgress(++done, total);
        }).catch((e) => { failure = e; }).finally(() => { inFlight.delete(p); });
      inFlight.add(p);
      while (inFlight.size >= pool.size * 2) await Promise.race(inFlight);
    }
    await Promise.all(inFlight);
  } finally { reader.close(); pool.close(); }
  if (failure) throw failure;
  const seconds = (performance.now() - t0) / 1000;
  const stages = Object.entries(sum).filter(([k]) => k).map(([k, v]) => [k, v / Math.max(1, done)] as [string, number]);
  return { frames: done, workers, seconds, fps: done / seconds, perFrame: stages.reduce((a, [, v]) => a + v, 0), stages, ran };
}

// ---------- LUT export (M5) ----------
import { lutSettings, lutChunks, lutChunk, readChunk } from './lut';

/** Run the LUT's patch pictures through the chain on the worker pool and read them into a table (sRGB 0-1, red
 *  fastest). Returns the table, what was taken out of the look, and the Run Log of the first render. */
export async function makeLut(set: ChainSettings, n: number, spec: Spec, onProgress: (done: number, total: number) => void,
  cancelled: () => boolean, gpu = true): Promise<{ table: Float32Array; neutralised: string[]; log: unknown } | null> {
  const { set: ls, neutralised } = lutSettings(set);
  const total = lutChunks(n), table = new Float32Array(n * n * n * 3), pool = new Pool(spec);
  let done = 0, log: unknown = null, failure: Error | null = null;
  const inFlight = new Set<Promise<void>>();
  try {
    for (let k = 0; k < total; k++) {
      if (cancelled() || failure) break;
      const p: Promise<void> = pool.frame({ type: 'frame', job: k, frame: 0, settings: ls, a: { kind: 'image', img: lutChunk(k, n) }, want: { rgb16: true }, gpu })
        .then((r) => { if (r.log && !log) log = r.log; readChunk(k, n, r.rgb16!, table); onProgress(++done, total); })
        .catch((e) => { failure = e; }).finally(() => { inFlight.delete(p); });
      inFlight.add(p);
      while (inFlight.size >= pool.size * 2) await Promise.race(inFlight);
    }
    await Promise.all(inFlight);
  } finally { pool.close(); }
  if (failure) throw failure;
  return cancelled() ? null : { table, neutralised, log };
}
