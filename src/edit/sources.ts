// EDIT mode: getting each piece of media's picture for a frame. Uses exactly the readers the other tabs use
// (videoClip / captureClip / stillToLinear from the TV CHAIN tab, readCaption from the start-up builder), so a clip
// in an edit is the same picture it is everywhere else. Two qualities: 'full' for export and "through the look",
// 'preview' (smaller video decode) for scrubbing and playing the clean picture.
import { videoClip, captureClip, stillToLinear, Clip as VideoClip, RateMode, Motion } from '../chain/media';
import { bridge, Probe } from '../desktop/bridge';
import type { LinearImage } from '../chain/exr';
import { readCaption, captionAt, decodePng, captionPlanes, CaptionSource, KeyPlanes } from '../chain/extras/caption';
import { prepareLive, liveFrame, fieldSig, fieldsFor } from '../machine/live';
import type { Prepared } from '../machine/motion';
import type { MixLayer } from '../chain/engine';
import { TubeMemory } from '../chain/temporal';
import { SpecTable } from '../chain/spec';
import type { ChainSettings } from '../chain/settings';
import { Media, Clip, picOf } from './project';
import { Fetch, generatorPicture, keyOverBlack } from './mix';
import { getFiles } from './store';
import { type Field } from '../chain/frames';
import type { Planes } from '../chain/planes';

export type Quality = 'full' | 'preview';
/** The TV CHAIN tab reads a video at 1080 lines (more when zoomed in, in steps of half a zoom); a photo at 2048. */
const zoomCap = (m: Media, c?: Clip) => { const z = (c ? picOf(c, m) : m.pic ?? {}).place?.zoom ?? 1; return Math.ceil(Math.max(1, z) * 2) / 2; };

export { paintPlanes } from './paintpic';
import { paintPlanes } from './paintpic';

export class Sources implements Fetch {
  private probes = new Map<string, Promise<Probe>>();
  private videos = new Map<string, Promise<VideoClip>>();
  private photos = new Map<string, Promise<LinearImage>>();
  private captions = new Map<string, Promise<CaptionSource>>();
  private paints = new Map<string, Promise<KeyPlanes[]>>();
  /** live captions: each one's pages made ready once, and its last few different frames (a held page is one frame) */
  private lives = new Map<string, Prepared[]>();
  private liveFrames = new Map<string, KeyPlanes>();
  /** export: one reader per clip, read straight through (plus the tube camera's memory when the look has one) */
  private readers = new Map<string, { next: number; rd: { next(): Promise<LinearImage | null>; close(): void }; clip: VideoClip; tube: TubeMemory | null }>();

  /** read videos straight through (while playing) instead of opening the file at each frame */
  sequential = false;
  /** an export: hand videos and captures over as raw fields (`{ kind: 'field' }` layers), unpacked on the engine
   *  workers (src/chain/frames.ts materialiseMix), unless the look's tube camera needs them here */
  raw = false;
  constructor(public quality: Quality = 'full', private spec?: SpecTable, private look?: ChainSettings) {}

  forget(mediaId?: string) {
    for (const map of [this.probes, this.videos, this.photos, this.captions, this.paints, this.lives, this.liveFrames] as Map<string, unknown>[])
      for (const k of [...map.keys()]) if (!mediaId || k.startsWith(mediaId)) map.delete(k);
  }
  /** playing the clean picture: the fields as they come from the file, unpacked only when shown */
  private raws = new Map<string, { next: number; rd: { next(): Promise<Field | null>; close(): void } }>();
  close() {
    for (const r of this.readers.values()) r.rd.close(); this.readers.clear();
    for (const r of this.raws.values()) r.rd.close(); this.raws.clear();
  }
  /** stop reading clips that are no longer on air */
  closeExcept(ids: Set<string>) {
    for (const [k, r] of this.readers) if (!ids.has(k)) { r.rd.close(); this.readers.delete(k); }
    for (const [k, r] of this.raws) if (!ids.has(k)) { r.rd.close(); this.raws.delete(k); }
  }

  probe(m: Media): Promise<Probe> {
    if (!bridge || !m.path) return Promise.reject(new Error(`${m.name}: videos need the desktop app.`));
    let p = this.probes.get(m.id);
    if (!p) { p = bridge.probe(m.path); this.probes.set(m.id, p); p.catch(() => this.probes.delete(m.id)); }
    return p;
  }
  /** a video or capture as the TV CHAIN tab reads it */
  movie(m: Media, c?: Clip): Promise<VideoClip> {
    const lines = this.quality === 'preview' ? 576 : 1080 * zoomCap(m, c);
    const key = `${m.id}|${lines}`;
    let v = this.videos.get(key);
    if (!v) {
      v = (async () => {
        if (!bridge || !m.path) throw new Error(`${m.name}: needs the desktop app.`);
        if (m.kind === 'capture') {
          const names = await bridge.listFolder(m.path);
          const sep = m.path.includes('\\') ? '\\' : '/';
          const frames = names.filter((n) => /^frame_\d+\.exr$/i.test(n)).sort().map((n) => m.path + sep + n);
          let meta: Record<string, unknown> | null = null;
          if (names.includes('capture.json')) { try { meta = JSON.parse(new TextDecoder().decode(await bridge.readFile(m.path + sep + 'capture.json'))); } catch { /* */ } }
          return captureClip(m.name, frames, meta);
        }
        return videoClip(m.path, await this.probe(m), (m.rate ?? 'native') as RateMode, (m.motion ?? 'interlaced') as Motion, lines);
      })();
      this.videos.set(key, v); v.catch(() => this.videos.delete(key));
    }
    return v;
  }
  private photo(m: Media, c?: Clip): Promise<LinearImage> {
    const side = this.quality === 'preview' ? 1024 : 2048 * zoomCap(m, c);
    const key = `${m.id}|${side}`;
    let p = this.photos.get(key);
    if (!p) {
      p = (async () => {
        let blob: Blob;
        if (m.blob) { const f = (await getFiles(m.blob))?.[0]; if (!f) throw new Error(`${m.name}: its picture is missing from app storage.`); blob = new Blob([f.data as BlobPart]); }
        else if (bridge && m.path) blob = new Blob([(await bridge.readFile(m.path)) as BlobPart]);
        else throw new Error(`${m.name}: can't be read here.`);
        return (await stillToLinear(blob, m.name, side)).img;
      })();
      this.photos.set(key, p); p.catch(() => this.photos.delete(key));
    }
    return p;
  }
  caption(m: Media): Promise<CaptionSource> {
    let c = this.captions.get(m.id);
    if (!c) {
      c = (async () => { const fs = m.blob ? await getFiles(m.blob) : undefined; if (!fs?.length) throw new Error(`${m.name}: its pages are missing from app storage.`); return readCaption(fs); })();
      this.captions.set(m.id, c); c.catch(() => this.captions.delete(m.id));
    }
    return c;
  }
  paint(m: Media): Promise<KeyPlanes[]> {
    let p = this.paints.get(m.id);
    if (!p) {
      p = (async () => {
        const fs = (m.blob ? await getFiles(m.blob) : undefined)?.filter((f) => /\.png$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        if (!fs?.length) throw new Error(`${m.name}: its pictures are missing from app storage.`);
        const out: KeyPlanes[] = [];
        for (const f of fs) { const d = await decodePng(f.data); out.push(paintPlanes(d.data, d.width, d.height)); }
        return out;
      })();
      this.paints.set(m.id, p); p.catch(() => this.paints.delete(m.id));
    }
    return p;
  }

  /** The two fields of a video or capture at frame t as they come from the file, read straight on from the frame
   *  before (speed, 3 Dec 2026). They are unpacked into pictures only where they are used: on an engine worker for an
   *  export, and only the first field for the clean picture. Fields skipped to keep time are never unpacked. Same
   *  reading order and the same unpacking code as `fields`, so the pictures are identical. */
  private async rawFieldsAt(m: Media, t: number, c: Clip): Promise<{ a: Field; b?: Field }> {
    const v = await this.movie(m, c);
    const last = Math.max(0, Math.floor(v.fields / 2) - 1);
    t = Math.min(Math.max(0, t), last);
    let r = this.raws.get(c.id);
    if (r && t > r.next && t - r.next <= 25) {
      while (r.next < t) { await r.rd.next(); await r.rd.next(); r.next++; }   // two fields a frame
    }
    if (!r || r.next !== t) {
      r?.rd.close();
      r = { next: t, rd: await v.rawFields(t * 2, Math.max(2, v.fields - t * 2)) };
      this.raws.set(c.id, r);
    }
    const a = await r.rd.next();
    if (!a) throw new Error(`${m.name}: ran out of pictures at frame ${t}.`);
    const b0 = await r.rd.next();
    r.next = t + 1;
    return { a, b: v.interlacedSource && b0 && b0 !== a ? b0 : undefined };
  }
  /** an export reads raw fields unless the look has a tube camera (its memory needs every field as a picture, here) */
  private rawExport(m: Media, c: Clip) {
    if (!this.raw || this.quality !== 'full') return false;
    const set = this.look ? { ...this.look, ...picOf(c, m) } : null;
    return !(set && this.spec && TubeMemory.wanted(set));
  }

  /** the two fields of a video or capture at frame t (random access: opens the file there) */
  private async fields(m: Media, t: number, c: Clip): Promise<{ a: LinearImage; b?: LinearImage }> {
    const v = await this.movie(m, c);
    const last = Math.max(0, Math.floor(v.fields / 2) - 1);
    t = Math.min(Math.max(0, t), last);
    // export (and playing): keep reading straight on from the frame before
    if (this.sequential || (this.quality === 'full' && this.spec && this.look)) {
      let r = this.readers.get(c.id);
      // playing a little behind: read on to catch up rather than open the file again
      if (r && t > r.next && t - r.next <= 25 && !r.tube) {
        while (r.next < t) { await r.rd.next(); await r.rd.next(); r.next++; }   // two fields a frame
      }
      if (!r || r.next !== t) {
        r?.rd.close();
        const set = this.look ? { ...this.look, ...picOf(c, m) } : null;
        r = { next: t, rd: await v.reader(t * 2, Math.max(2, v.fields - t * 2)), clip: v,
          tube: set && this.spec && this.quality === 'full' && TubeMemory.wanted(set) ? new TubeMemory(this.spec, set) : null };
        this.readers.set(c.id, r);
      }
      const a0 = await r.rd.next();
      if (!a0) throw new Error(`${m.name}: ran out of pictures at frame ${t}.`);
      const b0 = v.interlacedSource ? await r.rd.next() : null;
      if (!v.interlacedSource) await r.rd.next();
      r.next = t + 1;
      // a tube camera remembers the fields before (lag, comet tails), as the TV CHAIN tab's export does
      const a = r.tube ? r.tube.field(a0) : a0, b = r.tube ? r.tube.field(b0 ?? a0) : b0;
      return { a, b: b && b !== a ? b : undefined };
    }
    const rd = await v.reader(t * 2, 2);
    try {
      const a = await rd.next(), b = await rd.next();
      if (!a) throw new Error(`${m.name}: no picture at frame ${t}.`);
      return { a, b: v.interlacedSource && b && b !== a ? b : undefined };
    } finally { rd.close(); }
  }

  /** the frame of a paint sequence at t (held for "repeat" frames; loops or holds the last) */
  private async paintAt(m: Media, t: number): Promise<KeyPlanes> {
    const fr = await this.paint(m);
    const i = Math.floor(t / Math.max(1, m.repeat ?? 1));
    return fr[m.loop ? i % fr.length : Math.min(fr.length - 1, i)];
  }

  /** frame t of a live caption clip `len` frames long: the CAPTION tab's own picture at that length */
  private liveAt(m: Media, t: number, len: number): KeyPlanes {
    const l = m.live!;
    let preps = this.lives.get(m.id);
    if (!preps) { preps = prepareLive(l); this.lives.set(m.id, preps); }
    t = Math.max(0, Math.min(len - 1, t));
    const total = fieldsFor(l, len);
    const sig = `${m.id}|${fieldSig(l, preps, t * 2, total)}|${fieldSig(l, preps, t * 2 + 1, total)}`;
    let k = this.liveFrames.get(sig);
    if (!k) {
      const img = liveFrame(l, preps, t, len);
      k = captionPlanes(img.data, img.width, img.height);
      this.liveFrames.set(sig, k);
      if (this.liveFrames.size > 12) this.liveFrames.delete(this.liveFrames.keys().next().value!);
    }
    return k;
  }

  async key(m: Media, t: number, c?: Clip): Promise<KeyPlanes> {
    if (m.live) return this.liveAt(m, c ? t - c.in : t, c?.len ?? Math.ceil(m.live.fields / 2));
    if (m.kind === 'caption') return captionAt(await this.caption(m), t);
    if (m.kind === 'paint') return this.paintAt(m, t);
    throw new Error(`${m.name} can't be keyed: put it on a picture track.`);
  }

  /** The clean picture's view of a layer (preview.ts): a video or capture as its first field straight from the file
   *  (unpacked on a clean-picture worker), a photo as its picture (kept: a still), or a signal. */
  async cleanPicture(m: Media, t: number, c: Clip): Promise<{ kind: 'field'; field: Field } | { kind: 'linear'; img: LinearImage; still: boolean } | { kind: 'signal'; rgb: Planes }> {
    if (m.kind === 'video' || m.kind === 'capture') {
      if (this.sequential) return { kind: 'field', field: (await this.rawFieldsAt(m, t, c)).a };
      const v = await this.movie(m, c);
      t = Math.min(Math.max(0, t), Math.max(0, Math.floor(v.fields / 2) - 1));
      const rd = await v.rawFields(t * 2, 2);
      try { const a = await rd.next(); if (!a) throw new Error(`${m.name}: no picture at frame ${t}.`); return { kind: 'field', field: a }; }
      finally { rd.close(); }
    }
    if (m.kind === 'photo') return { kind: 'linear', img: await this.photo(m, c), still: true };
    const s = await this.picture(m, t, c);
    return s.kind === 'signal' ? { kind: 'signal', rgb: s.rgb } : { kind: 'linear', img: s.img, still: false };
  }

  async picture(m: Media, t: number, c: Clip): Promise<MixLayer['src']> {
    switch (m.kind) {
      case 'video': case 'capture': {
        if (this.rawExport(m, c)) { const f = await this.rawFieldsAt(m, t, c); return { kind: 'field', a: f.a, b: f.b } as unknown as MixLayer['src']; }
        const f = await this.fields(m, t, c); return { kind: 'linear', img: f.a, img2: f.b };
      }
      case 'photo': return { kind: 'linear', img: await this.photo(m, c) };
      case 'generator': return { kind: 'signal', name: m.name, rgb: generatorPicture(m, t) };
      case 'caption': case 'paint': return { kind: 'signal', name: m.name, rgb: keyOverBlack(await this.key(m, t, c)) };
      default: throw new Error(`${m.name} has no picture.`);
    }
  }
}
