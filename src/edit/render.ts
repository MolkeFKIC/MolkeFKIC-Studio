// EDIT mode: exporting the edit. The sound is mixed first (every clip's own sound, the SOUND track and line-up
// tone, with their fades and levels) into one WAV. Then each frame: the vision mixer's sources are fetched in order on
// this thread (videos read straight through, a tube camera's memory kept per clip), and the engine workers run the
// mix through the look (every camera through its own stages A to F, then one pass of G onward) on every core.
import { Pool, outputArgs, type VideoExport } from '../chain/media';
import { bridge } from '../desktop/bridge';
import type { Spec } from '../chain/spec';
import { SpecTable } from '../chain/spec';
import type { ChainSettings } from '../chain/settings';
import type { FromWorker, Want } from '../chain/worker';
import { xspec } from '../chain/extras/xspec';
import { Project, FPS, projectLength, toneSpans, tc, soundPlan, programmeAt } from './project';
import { burnSubs, toSrt } from './subs';
import { buildMix } from './mix';
import { Sources } from './sources';
import { readWav, writeWav, type AudioLook } from '../audio';
import type { ToAudioWorker, FromAudioWorker } from '../audio/worker';
import AudioWorker from '../audio/worker?worker&inline';

export type EditOut = VideoExport | { kind: 'png16'; folder: string; base: string };
export interface EditProgress { done: number; total: number; fps: number; eta: number }

export const editRange = (p: Project) => {
  const len = projectLength(p);
  const r = p.range && p.range.to > p.range.from ? p.range : { from: 0, to: len };
  return { from: Math.max(0, Math.min(r.from, len)), to: Math.max(0, Math.min(r.to, len)) };
};

/** The AUDIO tab's period sound on the mixed WAV (its own engine, in its own worker so the tab stays smooth).
 *  A mono look (FM, VHS linear track) comes back as one channel: it is sent to both sides, as a mono TV would. */
export async function audioLook(wav: Uint8Array, look: AudioLook | null): Promise<{ wav: Uint8Array; look: string | null }> {
  if (!look) return { wav, look: null };
  const src = readWav(wav);
  const w = new AudioWorker();
  try {
    const r = await new Promise<FromAudioWorker>((res) => {
      w.onmessage = (e: MessageEvent<FromAudioWorker>) => res(e.data);
      w.onerror = (e) => res({ job: 1, ok: false, error: e.message });
      const msg: ToAudioWorker = { job: 1, rate: src.rate, channels: src.channels, look };
      w.postMessage(msg, src.channels.map((c) => c.buffer as ArrayBuffer));
    });
    if (!r.ok) throw new Error(`The period sound failed: ${r.error}`);
    const channels = r.channels.length === 1 ? [r.channels[0], r.channels[0]] : r.channels;
    return { wav: writeWav({ rate: r.rate, channels }, 24), look: look.name };
  } finally { w.terminate(); }
}

/** The sound parts for FFmpeg's mix, in programme seconds from the start of the range (project.ts soundPlan, the
 *  same parts the preview plays), and the line-up tone. */
export function soundParts(p: Project, from: number, to: number, speedFilter: Map<string, string> = new Map(), onlyTracks?: Set<string>) {
  const parts: { file?: string; tone?: { hz: number; amp: number }; at: number; from: number; dur: number; gainDb: number; fadeIn: number; fadeOut: number; af?: string; inCurve?: string; outCurve?: string; vol?: { t: number; db: number }[] }[] = [];
  for (const s of soundPlan(p, from, to)) {
    if (!s.media.path || (onlyTracks && !onlyTracks.has(s.clip.track))) continue;
    parts.push({ file: s.media.path, at: (s.at - from) / FPS, from: s.from / FPS, dur: s.dur / FPS, gainDb: s.gainDb, fadeIn: s.fadeIn / FPS, fadeOut: s.fadeOut / FPS,
      ...(s.inCurve ? { inCurve: 'qsin' } : {}), ...(s.outCurve ? { outCurve: 'qsin' } : {}),
      ...(s.vol ? { vol: s.vol.map((q) => ({ t: q.t / FPS, db: q.db })) } : {}),
      // a 24 fps film run at 25: its sound sped up with it (the TV CHAIN tab's filter)
      ...(s.media.rate === 'speedup' && speedFilter.has(s.media.id) ? { af: speedFilter.get(s.media.id) } : {}) });
  }
  const hz = xspec.num('X.lineup_tone'), amp = Math.pow(10, xspec.v('X.lineup_tone', 'dbfs') / 20);
  if (onlyTracks) return parts;                                       // (automatic subtitles: speech only, no tone)
  for (const [a, b] of toneSpans(p)) {
    const s = Math.max(a, from), e = Math.min(b, to);
    if (e > s) parts.push({ tone: { hz, amp }, at: (s - from) / FPS, from: 0, dur: (e - s) / FPS, gainDb: 0, fadeIn: 0.005, fadeOut: 0.005 });
  }
  return parts;
}

export async function exportEdit(p: Project, set: ChainSettings, spec: Spec, out: EditOut, encoders: string[], gpu: boolean,
  onProgress: (x: EditProgress) => void, cancelled: () => boolean, soundLook: AudioLook | null = null): Promise<{ written: string; log: unknown; sound: string | null }> {
  const b = bridge!;
  const { from, to } = editRange(p);
  const total = to - from;
  if (total <= 0) throw new Error('The edit is empty: put something on the timeline first.');
  const W = 768, H = 576;
  const base = out.kind === 'video' ? out.file.replace(/\.[^.\\/]+$/, '') : `${out.folder}/${out.base}`;
  const sources = new Sources('full', new SpecTable(spec), set);
  sources.raw = true; // videos and captures are unpacked on the engine workers, not here
  const pool = new Pool(spec);
  let enc = 0, written = '', sound: string | null = null, log: unknown = null, failure: Error | null = null;
  try {
    // ---------- sound ----------
    if (out.kind === 'video' && out.sound) {
      sound = `${base}_sound.wav`;
      // the speed-up filter needs the video's own rate and sample rate (FFmpeg reads them)
      const speed = new Map<string, string>();
      for (const m of p.media) if (m.kind === 'video' && m.rate === 'speedup') {
        const pr = await sources.probe(m);
        speed.set(m.id, `asetrate=${pr.sampleRate}*25/${+pr.fps.toFixed(6)},aresample=${pr.sampleRate}`);
      }
      const parts = soundParts(p, from, to, speed);
      const r = await b.mixAudio({ out: sound, seconds: total / FPS, parts });
      if (!r.ok) throw new Error(`The sound mix failed: ${r.error}`);
      const looked = await audioLook(await b.readFile(sound), soundLook);
      if (looked.look) await b.writeFile(sound, looked.wav);
    }
    // ---------- pictures ----------
    let want: Want;
    if (out.kind === 'video') {
      const o = outputArgs(out, encoders);
      enc = await b.encodeOpen({ file: out.file, width: W, height: H, fps: 25, pixFmt: o.pixFmt, outArgs: o.args,
        audio: sound ? { file: sound, start: 0, duration: total / FPS } : undefined });
      written = out.file; want = o.pixFmt === 'rgb24' ? { rgb24: true } : { rgb16: true };
    } else {
      written = `${out.folder}/${out.base}_%06d.png`;
      enc = await b.encodeOpen({ file: written, width: W, height: H, fps: 25, pixFmt: 'rgb48le',
        outArgs: ['-c:v', 'png', '-pix_fmt', 'rgb48be', '-f', 'image2', '-start_number', String(from)] });
      want = { rgb16: true };
    }
    const t0 = performance.now();
    const results = new Map<number, Extract<FromWorker, { type: 'frameDone' }>>();
    let next = from;
    const writeReady = async () => {
      while (results.has(next)) {
        const r = results.get(next)!; results.delete(next);
        if (r.log && !log) log = r.log;
        // the workers pack R G B for the encoder (the same bytes the 8-bit picture has, without its alpha)
        // subtitles over the finished picture (a modern overlay, after the look; none: the frame is untouched)
        burnSubs(r.rgb24 ?? r.rgb16!, W, H, p.subs, next);
        await b.encodeWrite(enc, r.rgb24 ?? r.rgb16!);
        next++;
        const done = next - from, secs = (performance.now() - t0) / 1000;
        onProgress({ done, total, fps: done / secs, eta: (total - done) / Math.max(1e-6, done / secs) });
      }
    };
    const inFlight = new Set<Promise<void>>();
    for (let f = from; f < to; f++) {
      if (cancelled() || failure) break;
      const src = await buildMix(p, f, sources);
      // videos that have gone off air: close their readers
      sources.closeExcept(new Set(programmeAt(p, f).flatMap((l) => (l.kind === 'one' ? [l.pic.clip.id] : [l.a.clip.id, l.b.clip.id]))));
      const job: Promise<void> = pool.frame({ type: 'mixframe', job: f, frame: f, settings: set, src, want, gpu })
        .then((r) => { results.set(r.frame, r); }).catch((e) => { failure = e; })
        .then(() => writeReady()).catch((e) => { failure = e; }).finally(() => { inFlight.delete(job); });
      inFlight.add(job);
      while (inFlight.size >= pool.size * 2) await Promise.race(inFlight);
    }
    await Promise.all(inFlight);
    await writeReady();
  } catch (e) { failure = e as Error; }
  finally { sources.close(); pool.close(); }
  if (enc) {
    const r = await b.encodeFinish(enc, cancelled() || !!failure);
    if (!r.ok && !failure) failure = new Error(r.error || 'FFmpeg could not finish the file.');
  }
  if (failure) throw failure;
  if (!cancelled()) {
    const runLog = { ...(log as object ?? {}), edit: { name: p.name, from: tc(from), to: tc(to), frames: total, media: p.media.map((m) => ({ name: m.name, kind: m.kind, path: m.path ?? null })), clips: p.clips },
      sound: sound ? { file: sound, tone: { hz: xspec.num('X.lineup_tone'), dbfs: xspec.v('X.lineup_tone', 'dbfs'), source: xspec.describe('X.lineup_tone') } } : null };
    await b.writeFile(`${base}_runlog.json`, new TextEncoder().encode(JSON.stringify(runLog, null, 1)));
    if (p.subs?.items.length) await b.writeFile(`${base}.srt`, new TextEncoder().encode(toSrt(p.subs, from, to)));
  }
  return { written, log, sound };
}
