// EDIT mode: the plain export (TV look off; MolkeFKIC, 3 Dec 2026: "export with the TV Chain look or without, keep both").
// The pictures are the clean preview's own (preview.ts, on the graphics card) at the edit's picture size, each video
// read straight through by FFmpeg (frame-accurate, nothing converted first), into an MP4. The sound is the same mix
// as the look's export (render.ts soundParts), and can be exported alone as an MP3.
// 25, 30, 50 or 60 frames a second (MolkeFKIC, 3 Dec 2026: 60 fps for OBS recordings; built 4 Dec 2026). The timeline counts
// in 25ths of a second; a faster export draws the programme between those frames (fades, moves and keyframes in
// between, each video read at the export's own rate), so a 60 fps OBS recording stays 60 fps.
import { bridge } from '../desktop/bridge';
import { h264 } from '../chain/export';
import type { ChainSettings } from '../chain/settings';
import { Project, Media, Clip, FPS, tc, programmeAt } from './project';
import { Preview, type Frame } from './preview';
import { toSrt } from './subs';
import { Sources } from './sources';
import { mediaTime, mediaRate } from './decks';
import { soundParts, editRange, audioLook, type EditProgress } from './render';
import type { AudioLook } from '../audio';

/** Each video read straight on by FFmpeg, one reader per clip, at the size it is drawn. */
export class Readers {
  private rd = new Map<string, { id: number; next: number; w: number; h: number }>();
  /** fps: the export's frame rate; frames are asked for in the clip's own 25ths of a second (fractions between) */
  constructor(private src: Sources, private maxH: number, private fps = FPS) {}
  async at(c: Clip, m: Media, srcFrame: number): Promise<Frame | null> {
    const b = bridge!;
    const f = Math.round(srcFrame * this.fps / FPS);           // the reader's own frame number at the export's rate
    let r = this.rd.get(c.id);
    if (r && f > r.next && f - r.next <= 50) { while (r.next < f) { await b.decodeRead(r.id); r.next++; } }
    if (!r || r.next !== f) {
      if (r) await b.decodeClose(r.id);
      const pr = await this.src.probe(m);
      const aspect = (pr.width * (pr.sar || 1)) / pr.height;
      const h = Math.min(this.maxH, pr.height) & ~1, w = Math.max(2, Math.round(h * aspect / 2) * 2);
      const rate = mediaRate(m);
      // frame f of the reader is the media at f / fps s (a sped-up film: its own frames)
      const vf = `${rate !== 1 ? `setpts=PTS/${rate.toFixed(8)},` : ''}fps=${this.fps},scale=${w}:${h}:flags=bicubic,setsar=1`;
      const id = await b.decodeOpen({ file: m.path!, start: Math.max(0, mediaTime(m, f * FPS / this.fps) - 0.5 / this.fps * rate), vf, width: w, height: h });
      r = { id, next: f, w, h }; this.rd.set(c.id, r);
    }
    const d = await b.decodeRead(r.id);
    r.next++;
    if (!d) return null;
    // FFmpeg hands 16-bit R G B: the top byte of each, with a full key
    const n = r.w * r.h, out = new Uint8Array(n * 4);
    for (let i = 0, j = 0; i < n; i++, j += 6) { out[i * 4] = d[j + 1]; out[i * 4 + 1] = d[j + 3]; out[i * 4 + 2] = d[j + 5]; out[i * 4 + 3] = 255; }
    return { kind: 'bytes', w: r.w, h: r.h, data: out };
  }
  /** readers for clips no longer on air are closed */
  async closeExcept(ids: Set<string>) { for (const [k, r] of this.rd) if (!ids.has(k)) { await bridge!.decodeClose(r.id); this.rd.delete(k); } }
  async close() { for (const r of this.rd.values()) await bridge!.decodeClose(r.id); this.rd.clear(); }
}

/** The sound of each 24 fps film run at 25 sped up with it (the TV CHAIN tab's filter), by media id. */
export async function speedFilters(p: Project, src: Sources): Promise<Map<string, string>> {
  const speed = new Map<string, string>();
  for (const m of p.media) if (m.kind === 'video' && m.rate === 'speedup') {
    const pr = await src.probe(m);
    speed.set(m.id, `asetrate=${pr.sampleRate}*25/${+pr.fps.toFixed(6)},aresample=${pr.sampleRate}`);
  }
  return speed;
}

/** The programme's sound mixed into one file (a .wav, or an .mp3), with the AUDIO tab's period sound if one is picked. */
export async function mixSound(p: Project, from: number, to: number, out: string, look: AudioLook | null, src: Sources): Promise<void> {
  const b = bridge!;
  const speed = await speedFilters(p, src);
  const seconds = (to - from) / FPS;
  const mp3 = /\.mp3$/i.test(out);
  const wav = mp3 && look ? out.replace(/\.mp3$/i, '_mix.wav') : out;
  const r = await b.mixAudio({ out: wav, seconds, parts: soundParts(p, from, to, speed) });
  if (!r.ok) throw new Error(`The sound mix failed: ${r.error}`);
  if (!look) return;
  const looked = await audioLook(await b.readFile(wav), look);
  if (looked.look) await b.writeFile(wav, looked.wav);
  if (mp3) {
    const r2 = await b.mixAudio({ out, seconds, parts: [{ file: wav, at: 0, from: 0, dur: seconds, gainDb: 0, fadeIn: 0, fadeOut: 0 }] });
    if (!r2.ok) throw new Error(`The MP3 failed: ${r2.error}`);
  }
}

export interface PlainOut { file: string; w: number; h: number; fps?: number; sound: boolean; soundLook: AudioLook | null }

/** The edit (or its marked part) as an MP4 with no TV look, at the edit's picture size. */
export async function exportPlain(p: Project, look: () => ChainSettings, out: PlainOut, encoders: string[],
  onProgress: (x: EditProgress) => void, cancelled: () => boolean): Promise<{ written: string }> {
  const b = bridge!;
  const { from, to } = editRange(p);
  const total = to - from;
  if (total <= 0) throw new Error('The edit is empty: put something on the timeline first.');
  const src = new Sources('full');
  const canvas = new OffscreenCanvas(out.w, out.h);
  const pv = new Preview(canvas, src, look);
  pv.burnOnly = true;
  const fps = out.fps ?? FPS, frames = Math.round(total * fps / FPS);      // the export's own frames
  const readers = new Readers(src, out.h, fps);
  pv.video = (c, m, f) => readers.at(c, m, f);
  let enc = 0, failure: Error | null = null;
  const wav = out.file.replace(/\.[^.\\/]+$/, '') + '_sound.wav';
  try {
    if (out.sound) await mixSound(p, from, to, wav, out.soundLook, src);
    const v = h264(encoders);
    const args = ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', ...v.args, '-movflags', '+faststart',
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', '-r', String(fps),
      ...(out.sound ? ['-c:a', 'aac', '-b:a', '320k', '-shortest'] : [])];
    enc = await b.encodeOpen({ file: out.file, width: out.w, height: out.h, fps, pixFmt: 'rgba', outArgs: args,
      audio: out.sound ? { file: wav, start: 0, duration: total / FPS } : undefined });
    const t0 = performance.now();
    for (let k = 0; k < frames; k++) {
      if (cancelled()) break;
      // the programme at this export frame's moment (in 25ths of a second; between frames at 30, 50 or 60)
      const f = fps === FPS ? from + k : from + k * FPS / fps;
      const rgba = await pv.read(p, f, out.w, out.h);
      await b.encodeWrite(enc, rgba);
      if (k % fps === 0) {
        await readers.closeExcept(new Set(programmeAt(p, f).flatMap((l) => (l.kind === 'one' ? [l.pic.clip.id] : [l.a.clip.id, l.b.clip.id]))));
      }
      const done = k + 1, secs = (performance.now() - t0) / 1000;
      onProgress({ done, total: frames, fps: done / secs, eta: (frames - done) / Math.max(1e-6, done / secs) });
    }
  } catch (e) { failure = e as Error; }
  finally { await readers.close().catch(() => {}); src.close(); }
  if (enc) {
    const r = await b.encodeFinish(enc, cancelled() || !!failure);
    if (!r.ok && !failure) failure = new Error(r.error || 'FFmpeg could not finish the file.');
  }
  if (failure) throw failure;
  if (!cancelled()) {
    const log = { edit: { name: p.name, from: tc(from), to: tc(to), frames: total, look: 'none (plain export)', size: `${out.w}x${out.h}`, fps } };
    await b.writeFile(out.file.replace(/\.[^.\\/]+$/, '') + '_runlog.json', new TextEncoder().encode(JSON.stringify(log, null, 1)));
    // the subtitles as an .srt beside the video too (for YouTube, or to load again)
    if (p.subs?.items.length) await b.writeFile(out.file.replace(/\.[^.\\/]+$/, '') + '.srt', new TextEncoder().encode(toSrt(p.subs, from, to)));
  }
  return { written: out.file };
}

/** The edit's sound alone as an MP3 (MolkeFKIC: "MP3 to pull audio"). */
export async function exportMp3(p: Project, file: string, look: AudioLook | null): Promise<string> {
  const { from, to } = editRange(p);
  if (to <= from) throw new Error('The edit is empty: put something on the timeline first.');
  const src = new Sources('full');
  try { await mixSound(p, from, to, file, look, src); } finally { src.close(); }
  return file;
}
