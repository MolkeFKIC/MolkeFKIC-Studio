// TV Chain: the stage cache, for the preview. When you move one control, only the stages that read it run again:
// a decoder or picture-tube change skips the camera, tape and PAL encoder; a picture-tube change skips the decoder
// too. Each stage's result is kept exactly as it was made (copied in and copied out, never shared), so a cached
// render is bit-for-bit the same as a fresh one (`npm run test:golden -- --cache` proves it on every case).
// Exports never use it: every video frame is a new picture.
import type { Source, RenderOptions, Result } from './engine';
import { render } from './engine';
import type { ChainSettings } from './settings';
import type { SpecTable } from './spec';

/** Rough size of a kept value in bytes (float arrays inside it). */
function sizeOf(v: unknown, seen = new Set<unknown>()): number {
  if (!v || typeof v !== 'object' || seen.has(v)) return 0;
  seen.add(v);
  if (ArrayBuffer.isView(v)) return v.byteLength;
  let n = 0;
  for (const x of Array.isArray(v) ? v : Object.values(v)) n += sizeOf(x, seen);
  return n;
}

export class StageCache {
  private map = new Map<string, { v: unknown; bytes: number }>();
  private ids = new WeakMap<object, number>();
  private next = 1;
  private used = 0;
  hits = 0; misses = 0;
  /** `budget`: bytes of memory it may hold (the oldest results go first) */
  constructor(public budget: number) {}

  /** A key for a stage's result: the picture it started from (by identity), the frame and the settings it reads. */
  key(stage: string, src: Source, frame: number, settings: unknown): string {
    const id = (o: object | undefined) => { if (!o) return 0; let k = this.ids.get(o); if (!k) { k = this.next++; this.ids.set(o, k); } return k; };
    // an edit's vision mixer never comes here (render() runs it without the cache)
    const pic = src.kind === 'linear' ? `L${id(src.img)}/${id(src.img2)}` : src.kind === 'signal' ? `S${id(src.rgb)}` : `M${id(src)}`;
    return `${stage}|${pic}|${frame}|${JSON.stringify(settings)}`;
  }
  get<T>(key: string): T | undefined {
    const e = this.map.get(key);
    if (!e) { this.misses++; return undefined; }
    this.hits++;
    this.map.delete(key); this.map.set(key, e); // most recently used goes to the back
    return e.v as T;
  }
  put(key: string, v: unknown) {
    const bytes = sizeOf(v);
    if (bytes > this.budget) return;
    const old = this.map.get(key);
    if (old) { this.used -= old.bytes; this.map.delete(key); }
    this.map.set(key, { v, bytes }); this.used += bytes;
    this.trim();
  }
  /** drop the oldest results until it fits its budget */
  trim() { for (const [k, e] of this.map) { if (this.used <= this.budget) break; this.map.delete(k); this.used -= e.bytes; } }
  clear() { this.map.clear(); this.used = 0; }
  get bytes() { return this.used; }
  /** render through this cache */
  render(src: Source, set: ChainSettings, s: SpecTable, progress: (msg: string) => void = () => {}, opt: RenderOptions = {}): Promise<Result> {
    return render(src, set, s, progress, { ...opt, cache: this });
  }
}
