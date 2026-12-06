// EDIT bin: a small picture of each thing in the bin (4 Dec 2026). Drawn off screen by its own preview (the same
// drawing as the monitor), one at a time and only while nothing plays, then kept for the session. Videos are read by
// FFmpeg (the desktop app); in the browser a video keeps its tag instead. Never touches what the monitor shows.
import { bridge } from '../desktop/bridge';
import type { ChainSettings } from '../chain/settings';
import { newProject, type Media } from './project';
import { Preview } from './preview';
import { Sources } from './sources';
import { Readers } from './plain';

const TW = 96, TH = 54;

export class Thumbs {
  private made = new Map<string, string | null>();   // media id: picture (data URL), or null when it can't be drawn
  private queue: Media[] = [];
  private busy = false;
  private src = new Sources('preview');
  private pv: Preview | null = null;
  private readers: Readers | null = null;
  constructor(private look: () => ChainSettings, private idle: () => boolean, private onMade: (id: string) => void) {}

  /** the picture for this media, or undefined while it is still to be drawn (it is asked for) */
  get(m: Media): string | null | undefined {
    if (this.made.has(m.id)) return this.made.get(m.id);
    if (m.kind === 'sound' || (m.kind === 'video' && !bridge)) { this.made.set(m.id, null); return null; }
    if (!this.queue.some((q) => q.id === m.id)) { this.queue.push(m); void this.run(); }
    return undefined;
  }
  forget(id: string) { this.made.delete(id); this.src.forget(id); this.pv?.forget(id); }

  private async run() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length) {
        if (!this.idle()) { await new Promise((r) => setTimeout(r, 500)); continue; }
        const m = this.queue.shift()!;
        this.made.set(m.id, await this.draw(m).catch(() => null));
        this.onMade(m.id);
      }
    } finally { this.busy = false; }
  }
  private async draw(m: Media): Promise<string | null> {
    if (!this.pv) {
      this.pv = new Preview(new OffscreenCanvas(TW, TH), this.src, this.look);
      this.readers = new Readers(this.src, TH * 2);
      const rd = this.readers;
      this.pv.video = (c, mm, f) => rd.at(c, mm, f);
    }
    const p = newProject();
    p.tracks = [{ id: 'v', kind: 'video', name: 'V' }];
    p.media = [m]; p.canvas = { w: 16, h: 9 };
    const f = m.frames > 1 ? Math.min(m.frames - 1, 25) : 0;
    p.clips = [{ id: `thumb-${m.id}`, media: m.id, track: 'v', start: 0, in: 0, len: Math.max(1, f + 1), fadeIn: 0, fadeOut: 0 }];
    const px = await this.pv.read(p, f, TW, TH);
    await this.readers!.close();
    const c = new OffscreenCanvas(TW, TH);
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px.buffer as ArrayBuffer, px.byteOffset, px.length), TW, TH), 0, 0);
    const blob = await c.convertToBlob({ type: 'image/png' });
    return await new Promise<string>((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result as string); fr.readAsDataURL(blob); });
  }
}
