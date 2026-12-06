// EDIT mode: the clean picture (TV look off) on the graphics card. Used for cutting and playing, and it is also the
// plain export's picture (plain.ts), so what you see is what you get. Each layer on air (project.ts programmeAt) is
// drawn in its shape with its crop, chroma key, exposure trim and level, over what is under it (gpu.ts). A DVE (a
// transition on a join, a way in or out, a move) is the DVE tab's own engine, run on a worker from the pictures read
// back off the graphics card (previewworker.ts). The TV look is never drawn here: "Through the look" and the look's
// export always run the whole TV Chain (mix.ts, src/chain/engine.ts).
//
// Speed (MolkeFKIC, 3 Dec 2026: "runs like a dream"): videos play on the computer's own decoder (decks.ts), photos are
// pictures on the graphics card, captions and paint are made once per frame of theirs, and only a DVE waits on the CPU.
// The frame-time meter (`stats`) says how long each frame took and how many were dropped while playing.
import type { ChainSettings } from '../chain/settings';
import type { Planes } from '../chain/planes';
import type { KeyPlanes } from '../chain/extras/caption';
import { bridge } from '../desktop/bridge';
import { Project, Media, Clip, Pic, programmeAt, picOf, projectLength, FPS } from './project';
import { drawSubs, subKey } from './subs';
import { xfAt, shapeIsIdentity, type XfState } from './layerfx';
import { Compositor, fitRect, type Draw, type Rect } from './gpu';
import { Decks, SoundDesk, mediaTime, mediaRate } from './decks';
import { Sources } from './sources';
import { generatorPicture } from './mix';
import { movesB } from './dvemix';
import { dvePreset } from '../dve/library';
import { getFiles } from './store';
import type { ToPreview, FromPreview } from './previewworker';
import PreviewWorker from './previewworker?worker&inline';

const W601 = 720, X0 = 9, PW = 702, H = 576;
const FULL: Rect = { x0: 0, y0: 0, x1: 1, y1: 1 };

/** A picture ready to go on the graphics card: something the browser can draw, or straight RGBA bytes. */
export type Frame = { kind: 'el'; src: TexImageSource; w: number; h: number } | { kind: 'bytes'; w: number; h: number; data: Uint8Array };
/** Where a video's picture comes from: the decks while cutting and playing, FFmpeg read straight on for the export. */
export type VideoFrames = (clip: Clip, m: Media, srcFrame: number, playing: boolean) => Promise<Frame | null>;

// ---------- the workers (captures and the DVE) ----------
let workers: Worker[] | null = null, nextId = 0, turn = 0;
const waiting = new Map<number, { ok: (r: FromPreview) => void; fail: (e: Error) => void }>();
type Job = ToPreview extends infer T ? T extends unknown ? Omit<T, 'id'> : never : never;
function work(job: Job, transfer: Transferable[] = []): Promise<FromPreview> {
  if (!workers) {
    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
    workers = Array.from({ length: n }, () => {
      const w: Worker = new PreviewWorker();
      w.onmessage = (e: MessageEvent<FromPreview>) => {
        const j = waiting.get(e.data.id); if (!j) return; waiting.delete(e.data.id);
        if (e.data.error) j.fail(new Error(e.data.error)); else j.ok(e.data);
      };
      return w;
    });
  }
  const id = ++nextId, w = workers[turn++ % workers.length];
  return new Promise((ok, fail) => { waiting.set(id, { ok, fail }); w.postMessage({ ...job, id } as ToPreview, transfer); });
}

/** a signal on the Rec. 601 grid (R'G'B' 0-1) as 702 x 576 RGBA bytes (the 4:3 picture area); `a`: its key */
export function signalBytes(p: Planes & { a?: Float32Array }): Uint8Array {
  const out = new Uint8Array(PW * H * 4);
  const q = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0);
  for (let y = 0; y < H; y++) for (let x = 0; x < PW; x++) {
    const i = y * W601 + x + X0, o = (y * PW + x) * 4;
    out[o] = q(p.r[i]); out[o + 1] = q(p.g[i]); out[o + 2] = q(p.b[i]); out[o + 3] = p.a ? q(p.a[i]) : 255;
  }
  return out;
}

/** Where a picture of aspect `a` sits in the frame: its framing (cut = fill, letterbox = whole, squeeze = stretched)
 *  then its move / zoom (PicSettings.place, as the TV CHAIN tab's Move). */
export function frameRect(a: number, frame: number, framing: string | undefined, place?: { zoom: number; x: number; y: number } | null): Rect {
  if (framing === 'squeeze') a = frame;
  const r = fitRect(a, frame, null);
  let w = r.x1 - r.x0, h = r.y1 - r.y0;
  if (framing === 'cut' && a !== frame) { const k = a > frame ? 1 / h : 1 / w; w *= k; h *= k; }
  const z = place?.zoom ?? 1; w *= z; h *= z;
  const cx = 0.5 + (place?.x ?? 0) * w / z, cy = 0.5 + (place?.y ?? 0) * h / z;
  return { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
}

/** fps: pictures shown a second; drawMs: time to make one (average); dropped: frames skipped to keep time; late: DVE
 *  frames not ready in time (the last one held) */
export interface PreviewStats { fps: number; drawMs: number; dropped: number; frames: number; late: number }

/** The clean picture. One per monitor (and one for an export). */
export class Preview {
  readonly comp: Compositor;
  readonly decks: Decks;
  readonly sound = new SoundDesk();
  private slots = new Map<string, { tex: WebGLTexture; ver: string; used: number }>();
  private photos = new Map<string, Promise<ImageBitmap>>();
  private keys = new Map<string, Uint8Array>();
  private gens = new Map<string, Uint8Array>();
  private captures = new Map<string, Promise<Frame>>();
  private dves = new Map<string, Uint8Array | Promise<Uint8Array>>();
  private renders = 0;
  private dveBusy = 0;
  /** the frame size of the picture being drawn (the canvas's) */
  w = 1024; h = 576;
  stats: PreviewStats = { fps: 0, drawMs: 0, dropped: 0, frames: 0, late: 0 };
  /** where each layer's picture sat in the frame last time it was drawn (before its shape): for the monitor's handles */
  readonly bases = new Map<string, Rect>();
  /** what to use for videos (default: the decks) */
  video: VideoFrames;

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas, private src: Sources, private look: () => ChainSettings, host?: HTMLElement) {
    this.comp = new Compositor(canvas);
    this.decks = new Decks(host ?? document.body);
    this.video = async (c, m, f, playing) => {
      const v = await this.decks.at(c.id, m, mediaTime(m, f), playing, mediaRate(m));
      return v && v.readyState >= 2 ? { kind: 'el', src: v, w: v.videoWidth, h: v.videoHeight } : null;
    };
  }

  /** the frame's size from the project: its canvas (TV look off) or PAL 4:3 (TV look on), `lines` tall */
  setFrame(aspect: number, lines = 576) { this.h = lines; this.w = Math.round(lines * aspect / 2) * 2; this.comp.aspect = this.w / this.h; }

  // ---------- one layer's picture ----------
  private slot(key: string): { tex: WebGLTexture; ver: string; used: number } {
    let s = this.slots.get(key);
    if (!s) { s = { tex: this.comp.texture(), ver: '', used: 0 }; this.slots.set(key, s); }
    s.used = this.renders;
    return s;
  }
  private put(key: string, ver: string, fr: Frame): WebGLTexture {
    const s = this.slot(key);
    if (fr.kind === 'el') { this.comp.upload(s.tex, fr.src); s.ver = ''; }       // a playing video: every time
    else if (s.ver !== ver) { this.comp.uploadBytes(s.tex, fr.w, fr.h, fr.data); s.ver = ver; }
    return s.tex;
  }
  private photo(m: Media): Promise<ImageBitmap> {
    let p = this.photos.get(m.id);
    if (!p) {
      p = (async () => {
        let blob: Blob;
        if (m.blob) { const f = (await getFiles(m.blob))?.[0]; if (!f) throw new Error(`${m.name}: its picture is missing from app storage.`); blob = new Blob([f.data as BlobPart]); }
        else if (bridge && m.path) blob = new Blob([(await bridge.readFile(m.path)) as BlobPart]);
        else throw new Error(`${m.name}: can't be read here.`);
        return createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      })();
      this.photos.set(m.id, p); p.catch(() => this.photos.delete(m.id));
    }
    return p;
  }
  private async keyBytes(m: Media, f: number, c: Clip): Promise<Uint8Array> {
    const id = `${m.id}|${c.id}|${f}`;
    let b = this.keys.get(id);
    if (!b) {
      const k: KeyPlanes = await this.src.key(m, f, c);
      b = signalBytes(k);
      this.keys.set(id, b);
      if (this.keys.size > 24) this.keys.delete(this.keys.keys().next().value!);
    }
    return b;
  }
  private genBytes(m: Media, t: number): Uint8Array {
    const still = m.gen?.kind !== 'clock';
    const id = still ? `${m.gen?.kind ?? 'black'}` : `${m.id}|${t}`;
    let b = this.gens.get(id);
    if (!b) { b = signalBytes(generatorPicture(m, t)); this.gens.set(id, b); if (this.gens.size > 12) this.gens.delete(this.gens.keys().next().value!); }
    return b;
  }
  private capture(m: Media, f: number, c: Clip): Promise<Frame> {
    const id = `${m.id}|${c.id}|${f}`;
    let p = this.captures.get(id);
    if (!p) {
      p = (async () => {
        const s = await this.src.cleanPicture(m, f, c);
        if (s.kind !== 'field') throw new Error(`${m.name}: not a capture.`);
        const r = await work({ kind: 'capture', field: s.field, maxW: 1280 });
        return { kind: 'bytes', w: r.w!, h: r.h!, data: r.rgba! } as Frame;
      })();
      this.captures.set(id, p); p.catch(() => this.captures.delete(id));
      if (this.captures.size > 6) this.captures.delete(this.captures.keys().next().value!);
    }
    return p;
  }

  /** a layer's draw (its texture, where it sits, its shape, key and level), or null when it has no picture yet */
  async layer(q: Pic, playing: boolean): Promise<Draw | null> {
    const m = q.media, c = q.clip, aspect = this.w / this.h;
    const ps = picOf(c, m);
    let fr: Frame | null = null, ver = '', base: Rect;
    switch (m.kind) {
      case 'video': fr = await this.video(c, m, q.srcFrame, playing); ver = `${q.srcFrame}`; break;
      case 'photo': { const b = await this.photo(m); fr = { kind: 'el', src: b, w: b.width, h: b.height }; break; }
      case 'capture': { const sf = Math.floor(q.srcFrame); fr = await this.capture(m, sf, c); ver = `${sf}`; break; }
      case 'generator': fr = { kind: 'bytes', w: PW, h: H, data: this.genBytes(m, q.t) }; ver = m.gen?.kind === 'clock' ? `${q.t}` : 'still'; break;
      case 'caption': case 'paint': { const sf = Math.floor(q.srcFrame); fr = { kind: 'bytes', w: PW, h: H, data: await this.keyBytes(m, sf, c) }; ver = `${sf}`; break; }
      default: return null;
    }
    if (!fr || !fr.w || !fr.h) return null;
    // signals (generators, captions, paint) are the 4:3 picture; videos, photos and captures have their own shape
    const signal = m.kind === 'generator' || m.kind === 'caption' || m.kind === 'paint';
    base = signal ? fitRect(4 / 3, aspect, null) : frameRect(fr.w / fr.h, aspect, ps.framing ?? this.look().framing, ps.place);
    this.bases.set(c.id, base);
    // a photo's texture is the same picture every frame: uploaded once
    const tex = fr.kind === 'el' && m.kind === 'photo' ? this.photoTex(m, fr) : this.put(c.id, ver, fr);
    const s: XfState | null = c.xf ? xfAt(c.xf, q.t) : null;
    return { tex, base, shape: s && !shapeIsIdentity(s) ? s : null, alpha: q.level, chroma: c.key?.on ? c.key : null,
      gain: ps.exposureEV ? Math.pow(2, ps.exposureEV) : 1 };
  }
  private photoTex(m: Media, fr: Frame): WebGLTexture {
    const s = this.slot(`photo|${m.id}`);
    if (s.ver !== 'up') { this.comp.upload(s.tex, (fr as Extract<Frame, { kind: 'el' }>).src); s.ver = 'up'; }
    return s.tex;
  }

  // ---------- the DVE ----------
  /** some layers drawn into the DVE's 4:3 picture (702 x 576: the frame squeezed into it), read back */
  private grab(ops: Draw[]): Uint8Array {
    this.comp.begin(PW, H, 'fbo');
    for (const d of ops) this.comp.draw(d);
    return this.comp.read(PW, H);
  }
  /** a DVE frame from picture A and B (each a list of layers). While playing, a frame not ready yet is skipped
   *  (null) and comes in on its own; otherwise it's waited for. */
  private async dve(key: string, id: string, frame: number, frames: number, a: Draw[], b: Draw[] | null, playing: boolean): Promise<Draw | null> {
    const preset = dvePreset(id);
    if (!preset) return null;
    const layerKey = key.split('|').slice(0, 2).join('|'), slotKey = `dve|${layerKey}`;
    let r = this.dves.get(key);
    // while playing, no more DVE frames on their way than there are workers (the picture holds its last one meanwhile)
    if (!r && (!playing || this.dveBusy < (workers?.length ?? 1))) {
      const pa = this.grab(a), pb = b ? this.grab(b) : null;
      this.dveBusy++;
      const p = work({ kind: 'dve', preset, frame: Math.max(0, Math.min(frames - 1, frame)), frames: Math.max(1, frames), a: pa, b: pb }, pb ? [pa.buffer, pb.buffer] : [pa.buffer])
        .then((x) => { this.dves.set(key, x.rgba!); return x.rgba!; }).finally(() => { this.dveBusy--; });
      p.catch(() => this.dves.delete(key));
      this.dves.set(key, p); r = p;
      while (this.dves.size > 40) this.dves.delete(this.dves.keys().next().value!);
    }
    if (!r || r instanceof Promise) {
      if (playing) {
        // not ready: the last frame of this effect stays up (or the plain picture, when there is none yet)
        this.stats.late++;
        const s = this.slots.get(slotKey);
        if (s && s.ver) { s.used = this.renders; return { tex: s.tex, base: FULL, alpha: 1 }; }
        return null;
      }
      r = await r!;
    }
    const tex = this.put(slotKey, key, { kind: 'bytes', w: PW, h: H, data: r });
    return { tex, base: FULL, alpha: 1 };
  }

  // ---------- a whole frame ----------
  /** The draws for programme frame f, bottom to top. */
  async plan(p: Project, f: number, playing: boolean): Promise<Draw[]> {
    this.renders++;
    const ops: Draw[] = [];
    for (const l of programmeAt(p, f)) {
      if (l.kind === 'one') {
        const d = await this.layer(l.pic, playing);
        if (!d) continue;
        const e = l.edge, mv = l.pic.dve;
        if (e) {
          // a way in (or out) from what is under it: the DVE takes everything below and this picture
          const me = { ...d, alpha: 1 };
          const r = await this.dve(`${l.pic.clip.id}|e|${f}|${e.id}`, e.id, e.frame, e.frames, e.out ? [me] : ops.slice(), e.out ? ops.slice() : [me], playing);
          ops.push(r ?? d);
        } else if (mv && dvePreset(mv.id)) {
          const me = { ...d, alpha: 1 }, pr = dvePreset(mv.id)!;
          const r = await this.dve(`${l.pic.clip.id}|m|${f}|${mv.id}`, mv.id, mv.frame, mv.frames, movesB(pr) ? ops.slice() : [me], movesB(pr) ? [me] : ops.slice(), playing);
          ops.push(r ? { ...r, alpha: d.alpha } : d);
        } else ops.push(d);
      } else {
        const da = await this.layer(l.a, playing), db = await this.layer(l.b, playing);
        if (l.dve && da && db) {
          const r = await this.dve(`${l.b.clip.id}|j|${f}|${l.dve.id}`, l.dve.id, l.dve.frame, l.dve.frames, [da], [db], playing);
          if (r) { ops.push(r); continue; }
        }
        // a mix: the clip before, then the next one over it, rising
        if (da) ops.push(da);
        if (db) ops.push({ ...db, alpha: db.alpha * l.mix });
      }
    }
    // the subtitles over everything
    const sd = this.subs(p, f);
    if (sd) ops.push(sd);
    return ops;
  }
  private subCanvas: OffscreenCanvas | null = null;
  /** exports: subtitles only when they are to be burned in */
  burnOnly = false;
  private subs(p: Project, f: number): Draw | null {
    const k = subKey(p.subs, f);
    if (!k || (this.burnOnly && !p.subs?.burn)) return null;
    const ver = `${k}|${this.w}x${this.h}`, s = this.slot('subs');
    if (s.ver !== ver) {
      if (!this.subCanvas || this.subCanvas.width !== this.w || this.subCanvas.height !== this.h) this.subCanvas = new OffscreenCanvas(this.w, this.h);
      const x = this.subCanvas.getContext('2d', { willReadFrequently: true })!;
      x.clearRect(0, 0, this.w, this.h);
      drawSubs(x, this.w, this.h, p.subs, f);
      this.comp.uploadBytes(s.tex, this.w, this.h, x.getImageData(0, 0, this.w, this.h).data);
      s.ver = ver;
    }
    return { tex: s.tex, base: FULL, alpha: 1 };
  }
  /** Draw programme frame f on the canvas. */
  async show(p: Project, f: number, playing = false): Promise<void> {
    const t0 = performance.now();
    const ops = await this.plan(p, f, playing);
    this.comp.begin(this.w, this.h, 'screen');
    for (const d of ops) this.comp.draw(d);
    this.stats.drawMs = 0.8 * this.stats.drawMs + 0.2 * (performance.now() - t0);
    this.tidy();
  }
  /** Programme frame f drawn at w x h and read back (the plain export): RGBA, top line first, over black. */
  async read(p: Project, f: number, w: number, h: number): Promise<Uint8Array> {
    this.comp.aspect = w / h; this.w = w; this.h = h;
    const ops = await this.plan(p, f, false);
    this.comp.begin(w, h, 'fbo');
    for (const d of ops) this.comp.draw(d);
    this.tidy();
    return this.comp.read(w, h);
  }
  private tidy() {
    for (const [k, s] of this.slots) if (this.renders - s.used > 50) { this.comp.drop(s.tex); this.slots.delete(k); }
  }

  // ---------- playing ----------
  private raf = 0;
  get playing() { return !!this.raf; }
  /** Play from frame `from` with the sound; `onFrame` after each picture (the playhead). Stops at the end. */
  async play(getP: () => Project, from: number, onFrame: (f: number) => void, onEnd: () => void) {
    if (this.raf) return;
    const p0 = getP();
    await this.sound.start(getP, from);
    this.stats = { fps: 0, drawMs: this.stats.drawMs, dropped: 0, frames: 0, late: 0 };
    let busy = false, last = -1;
    const t0 = performance.now();
    const loop = () => {
      if (!this.raf) return;
      this.raf = requestAnimationFrame(loop);
      const clock = this.sound.clock();
      if (clock === null) return;
      const f = Math.max(from, Math.floor(clock));
      if (f >= projectLength(getP()) || f >= projectLength(p0) + FPS * 3600) { this.stop(); onEnd(); return; }
      if (f === last) return;
      if (busy) { this.stats.dropped += f - last > 1 ? 1 : 0; return; }
      if (last >= 0 && f - last > 1) this.stats.dropped += f - last - 1;
      last = f; busy = true;
      const p = getP();
      this.show(p, f, true).then(() => {
        this.stats.frames++;
        this.stats.fps = this.stats.frames / Math.max(1e-3, (performance.now() - t0) / 1000);
        const onAir = new Set(programmeAt(p, f).flatMap((l) => (l.kind === 'one' ? [l.pic.clip.id] : [l.a.clip.id, l.b.clip.id])));
        this.decks.tidy(onAir);
        onFrame(f);
      }).catch(() => {}).finally(() => { busy = false; });
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() {
    if (!this.raf) return;
    cancelAnimationFrame(this.raf); this.raf = 0;
    this.sound.stop(); this.decks.pauseAll();
  }
  /** a piece of media changed (its rate, its file): forget what was made from it */
  forget(mediaId?: string) {
    if (!mediaId) { this.photos.clear(); this.keys.clear(); this.captures.clear(); this.dves.clear(); this.decks.closeAll(); return; }
    this.photos.delete(mediaId);
    for (const map of [this.keys, this.captures] as Map<string, unknown>[]) for (const k of [...map.keys()]) if (k.startsWith(mediaId)) map.delete(k);
    this.dves.clear();
  }
  /** an edit changed: DVE frames made from the old pictures are stale */
  edited() { this.dves.clear(); this.keys.clear(); }
}
