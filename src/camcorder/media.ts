// CAMCORDER tab: rendering a whole clip (a video, a capture folder, or a still run as a clip) through the camcorder
// and out through FFmpeg (desktop app), and the on-screen display as a see-through PNG sequence for Unity.
import { LinearImage } from '../chain/exr';
import { SpecTable, Spec } from '../chain/spec';
import { Clip, outputArgs, VideoExport } from '../chain/media';
import { bridge } from '../desktop/bridge';
import { currentPerf } from '../chain/perf';
import { TubeMemory } from '../chain/temporal';
import { W601, H601 } from '../chain/pal';
import { PIC_X0, PIC_W } from '../chain/camera';
import { CamSettings, styleOf } from './models';
import { Autos, FrameControl, sceneStats } from './autos';
import { chainFor } from './engine';
import { drawOsd } from './osd';
import type { ToCamWorker, FromCamWorker } from './worker';
import CamWorker from './worker?worker&inline';
import SoundWorker from './soundworker?worker&inline';
import type { ToSoundWorker, FromSoundWorker } from './soundworker';
import { readWav, writeWav, Clip as AudioClip } from '../audio/wav';
import type { ChainSettings } from '../chain/settings';
import { PlaybackPlan, PlayFrame, timeline } from './playback';

/** What a clip export reads from: a clip (video, capture) or one picture held for `seconds`. */
export type CamSource = { kind: 'clip'; clip: Clip } | { kind: 'still'; img: LinearImage; name: string };
export interface CamProgress { done: number; total: number; fps: number; eta: number }

class Pool {
  private idle: Worker[] = []; private all: Worker[] = []; private waiting: ((w: Worker) => void)[] = [];
  constructor(spec: Spec, n = Math.max(1, Math.floor(currentPerf().workers))) {   // as many as the TV Chain (Performance settings)
    for (let i = 0; i < n; i++) { const w: Worker = new CamWorker(); w.postMessage({ type: 'spec', spec } as ToCamWorker); this.all.push(w); this.idle.push(w); }
  }
  get size() { return this.all.length; }
  async run(m: Extract<ToCamWorker, { type: 'frame' }>): Promise<Extract<FromCamWorker, { type: 'done' }>> {
    const w = this.idle.pop() ?? await new Promise<Worker>((r) => this.waiting.push(r));
    return new Promise((res, rej) => {
      w.onmessage = (e: MessageEvent<FromCamWorker>) => {
        const n = this.waiting.shift(); if (n) n(w); else this.idle.push(w);
        if (e.data.type === 'done') res(e.data); else rej(new Error(e.data.message));
      };
      const t: Transferable[] = [];
      if (m.a) t.push(m.a.r.buffer, m.a.g.buffer, m.a.b.buffer);
      if (m.b && m.b !== m.a) t.push(m.b.r.buffer, m.b.g.buffer, m.b.b.buffer);
      w.postMessage(m, t);
    });
  }
  close() { for (const w of this.all) w.terminate(); }
}
const copyImg = (i: LinearImage): LinearImage => ({ ...i, r: i.r.slice(), g: i.g.slice(), b: i.b.slice() });

/** One shot on a tape: a source, the camcorder settings it was shot with, where REC was pressed, how long. */
export interface TapeShot { src: CamSource; cam: CamSettings; fromFrame: number; frames: number }

/** Render frames 0..frames-1 (25 a second; the recording starts at `fromFrame` of the clip) into a video file. */
export function renderCamClip(src: CamSource, cam: CamSettings, fromFrame: number, frames: number, out: VideoExport,
  spec: Spec, encoders: string[], onProgress: (p: CamProgress) => void, cancelled: () => boolean, sound?: string): Promise<{ log: unknown; written: string }> {
  return renderCamTape([{ src, cam, fromFrame, frames }], out, spec, encoders, onProgress, cancelled, sound);
}

/** Render shots one after another into one video file, as a camcorder records a tape: REC, pause, REC. Each shot
 *  keeps its own settings (date and time, zoom, light); the joins get the record-start disturbance. */
export async function renderCamTape(shots: TapeShot[], out: VideoExport, spec: Spec, encoders: string[],
  onProgress: (p: CamProgress) => void, cancelled: () => boolean, sound?: string, play?: TapePlay): Promise<{ log: unknown; written: string }> {
  const b = bridge!;
  const W = 768, H = 576, o = outputArgs(out, encoders), rgb8 = o.pixFmt === 'rgb24';
  const total = play ? playFrames(shots, play).length : shots.reduce((a, s) => a + s.frames, 0);
  const one = shots.length === 1 && shots[0].src.kind === 'clip' ? shots[0] : null, clip0 = one?.src.kind === 'clip' ? one.src.clip : null;
  const enc = await b.encodeOpen({ file: out.file, width: W, height: H, fps: 25, pixFmt: o.pixFmt, outArgs: o.args,
    audio: sound ? { file: sound, start: 0, duration: total / 25 }
      : out.sound && clip0?.audio ? { file: clip0.audio.file, start: one!.fromFrame / 25 * clip0.audio.speed, duration: total / 25 * clip0.audio.speed, af: clip0.audio.af } : undefined });
  let log: unknown = null, failure: Error | null = null;
  const t0 = performance.now();
  try {
    await (play ? runPlayback : runShots)(shots, spec, rgb8 ? { rgb8: true } : { rgb16: true }, async (g, r) => {
      log ??= r.log;
      if (rgb8) { const a = r.after!, rgb = new Uint8Array(W * H * 3); for (let i = 0, j = 0; i < W * H; i++, j += 4) { rgb[i * 3] = a[j]; rgb[i * 3 + 1] = a[j + 1]; rgb[i * 3 + 2] = a[j + 2]; } await b.encodeWrite(enc, rgb); }
      else await b.encodeWrite(enc, r.rgb16!);
      const done = g + 1, secs = (performance.now() - t0) / 1000;
      onProgress({ done, total, fps: done / secs, eta: (total - done) / Math.max(1e-6, done / secs) });
    }, cancelled, play!);
  } catch (e) { failure = e as Error; }
  const r = await b.encodeFinish(enc, cancelled() || !!failure);
  if (!r.ok) throw new Error(r.error || 'FFmpeg could not finish the file.');
  if (failure) throw failure;
  return { log, written: out.file };
}

/** Run shots through the camcorder on a pool of workers; `sink` gets every finished frame in order (g = frame number
 *  on the whole tape). Used by the exports and the tab's Play preview. */
export async function runShots(shots: TapeShot[], spec: Spec, want: { rgb8?: boolean; rgb16?: boolean },
  sink: (g: number, r: Extract<FromCamWorker, { type: 'done' }>) => void | Promise<void>, cancelled: () => boolean): Promise<void> {
  const pool = new Pool(spec);
  const s = new SpecTable(spec);
  const results = new Map<number, Extract<FromCamWorker, { type: 'done' }>>();
  let next = 0, failure: Error | null = null, writing = false;
  const inFlight = new Set<Promise<void>>();
  const skipped = new Set<number>();
  const write = async () => {
    if (writing) return; writing = true;
    try {
      while (results.has(next) || skipped.has(next)) {
        if (skipped.has(next)) { skipped.delete(next); next++; continue; }
        const r = results.get(next)!; results.delete(next);
        await sink(next, r);
        next++;
      }
    } finally { writing = false; }
  };
  let g = 0;
  try {
    for (const shot of shots) {
      if (cancelled() || failure) break;
      const cam = shot.cam, frames = shot.frames, clip = shot.src.kind === 'clip' ? shot.src.clip : null;
      const autos = new Autos(cam);
      const tube = styleOf(cam.style).pickup === 'tube' ? new TubeMemory(s, chainFor(s, cam, { gainDb: 0 } as FrameControl)) : null;
      const reader = clip ? await clip.reader(shot.fromFrame * 2, frames * 2) : null;
      try {
        for (let f = 0; f < frames; f++, g++) {
          if (cancelled() || failure) break;
          let a: LinearImage | null, bb: LinearImage | null = null;
          if (reader) {
            a = await reader.next();
            if (!a) { for (let k = f; k < frames; k++) skipped.add(g + k - f); g += frames - f; break; }
            if (clip!.interlacedSource) bb = await reader.next(); else await reader.next();
          } else a = copyImg((shot.src as { img: LinearImage }).img);
          const ctl = autos.step(sceneStats(a), f, frames / 25);
          // a tube remembers the fields before (lag, comet tails): run them in order here, as the TV Chain does
          if (tube) { const a0 = a; a = tube.field(a0); if (bb) bb = tube.field(bb); else tube.field(a0); }
          const at = g;
          const job: Extract<ToCamWorker, { type: 'frame' }> = { type: 'frame', job: at, frame: f, cam, ctl, a, b: bb && bb !== a ? bb : undefined, want };
          const p: Promise<void> = pool.run(job).then((r) => { results.set(at, r); }).then(write).catch((e) => { failure = e; }).finally(() => { inFlight.delete(p); });
          inFlight.add(p);
          while (inFlight.size >= pool.size * 2) await Promise.race(inFlight);
        }
      } finally { reader?.close(); }
    }
    await Promise.all(inFlight); await write();
  } finally { pool.close(); }
  if (failure) throw failure;
}

/** How the tape is watched: a home VCR's playback moments (playback.ts) and/or the clip-show route into a TV Chain
 *  look. Absent = the tape played straight through on the home TV (runShots, exactly as before). */
export interface TapePlay { plan: PlaybackPlan; route?: ChainSettings }

/** The output frames for a tape played this way. */
export function playFrames(shots: TapeShot[], play: TapePlay): PlayFrame[] {
  const total = shots.reduce((a, s) => a + s.frames, 0);
  return play.plan.on ? timeline(total, play.plan, shots[0]?.cam.speed === 'LP', shots[0]?.cam.seed ?? 1) : Array.from({ length: total }, (_, g) => ({ tape: g }));
}

const DUMMY: LinearImage = { width: 1, height: 1, r: new Float32Array(1), g: new Float32Array(1), b: new Float32Array(1), source: 'blank tape', hdr: false } as LinearImage;

/** Like runShots, but the frames come in the order a VCR plays them (pause repeats one, search skips, review goes
 *  back), with the trick and the route on every job. The autos are worked out first, in recording order, so every
 *  recorded frame is the same whichever way it is watched. A tube's memory follows the frames as they are fetched
 *  (stand-in for paused and searched frames). */
export async function runPlayback(shots: TapeShot[], spec: Spec, want: { rgb8?: boolean; rgb16?: boolean },
  sink: (g: number, r: Extract<FromCamWorker, { type: 'done' }>) => void | Promise<void>, cancelled: () => boolean, play: TapePlay): Promise<void> {
  const s = new SpecTable(spec);
  // where each shot starts on the tape, and the autos for every recorded frame
  const starts: number[] = []; let total = 0;
  for (const sh of shots) { starts.push(total); total += sh.frames; }
  const ctls: FrameControl[] = new Array(total);
  for (let i = 0; i < shots.length; i++) {
    const sh = shots[i], autos = new Autos(sh.cam), clip = sh.src.kind === 'clip' ? sh.src.clip : null;
    if (!clip) { const st = sceneStats((sh.src as { img: LinearImage }).img); for (let f = 0; f < sh.frames; f++) ctls[starts[i] + f] = autos.step(st, f, sh.frames / 25); continue; }
    const rd = await clip.reader(sh.fromFrame * 2, sh.frames * 2);
    try {
      let last: FrameControl | null = null;
      for (let f = 0; f < sh.frames; f++) {
        if (cancelled()) return;
        const a = await rd.next(); await rd.next();
        last = a ? autos.step(sceneStats(a), f, sh.frames / 25) : last ?? autos.step(sceneStats(DUMMY), f, sh.frames / 25);
        ctls[starts[i] + f] = last;
      }
    } finally { rd.close(); }
  }
  const shotOf = (g: number) => { let i = shots.length - 1; while (i > 0 && starts[i] > g) i--; return i; };
  // fetching recorded frames: read on for short hops, open the clip again for a jump (review, a long cue)
  const readers = new Map<number, { rd: Awaited<ReturnType<Clip['reader']>>; next: number }>();
  const tubes = new Map<number, TubeMemory | null>();
  let held: { g: number; a: LinearImage; b: LinearImage | null } | null = null;
  const fetch = async (g: number): Promise<{ a: LinearImage; b: LinearImage | null }> => {
    if (held?.g === g) return { a: copyImg(held.a), b: held.b ? copyImg(held.b) : null };
    const i = shotOf(g), sh = shots[i], f = g - starts[i], clip = sh.src.kind === 'clip' ? sh.src.clip : null;
    if (!tubes.has(i)) tubes.set(i, styleOf(sh.cam.style).pickup === 'tube' ? new TubeMemory(s, chainFor(s, sh.cam, { gainDb: 0 } as FrameControl)) : null);
    const tube = tubes.get(i)!;
    let a: LinearImage, bb: LinearImage | null = null;
    if (!clip) a = copyImg((sh.src as { img: LinearImage }).img);
    else {
      let r = readers.get(i);
      if (!r || f < r.next || f - r.next > 50) { r?.rd.close(); r = { rd: await clip.reader((sh.fromFrame + f) * 2, (sh.frames - f) * 2), next: f }; readers.set(i, r); }
      while (r.next < f) { await r.rd.next(); await r.rd.next(); r.next++; }
      const x = await r.rd.next(), y = await r.rd.next(); r.next++;
      a = x ?? held?.a ?? DUMMY;
      if (clip.interlacedSource && y && y !== x) bb = y;
    }
    if (tube) { const a0 = a; a = tube.field(a0); if (bb) bb = tube.field(bb); else tube.field(a0); }
    held = { g, a, b: bb };
    return { a: copyImg(a), b: bb ? copyImg(bb) : null };
  };
  const tl = playFrames(shots, play);
  const pool = new Pool(spec);
  const results = new Map<number, Extract<FromCamWorker, { type: 'done' }>>();
  let next = 0, failure: Error | null = null, writing = false;
  const inFlight = new Set<Promise<void>>();
  const write = async () => {
    if (writing) return; writing = true;
    try { while (results.has(next)) { const r = results.get(next)!; results.delete(next); await sink(next, r); next++; } } finally { writing = false; }
  };
  try {
    let seen = false;   // blank frames before the recording take the first shot's settings, after it the last's
    for (let o = 0; o < tl.length; o++) {
      if (cancelled() || failure) break;
      const pf = tl[o], g = pf.tape < 0 ? (seen ? total - 1 : 0) : pf.tape;
      if (pf.tape >= 0) seen = true;
      const i = shotOf(g), sh = shots[i];
      const img = pf.tape < 0 ? { a: DUMMY, b: null } : await fetch(g);
      const trick = pf.trick ? { ...pf.trick, lp: sh.cam.speed === 'LP' } : undefined;
      const job: Extract<ToCamWorker, { type: 'frame' }> = { type: 'frame', job: o, frame: g - starts[i], cam: sh.cam, ctl: ctls[g], a: pf.tape < 0 ? copyImg(DUMMY) : img.a, b: img.b ?? undefined, want, trick, route: play.route };
      const p: Promise<void> = pool.run(job).then((r) => { results.set(o, r); }).then(write).catch((e) => { failure = e; }).finally(() => { inFlight.delete(p); });
      inFlight.add(p);
      while (inFlight.size >= pool.size * 2) await Promise.race(inFlight);
    }
    await Promise.all(inFlight); await write();
  } finally { pool.close(); for (const r of readers.values()) r.rd.close(); }
  if (failure) throw failure;
}

/** The camcorder's sound for one shot (sound.ts, in a worker): the clip's own sound through the camcorder's mike and
 *  tape, or for a still the camcorder's own noises. `tmpBase` names a scratch WAV beside the export. */
async function shotSound(shot: TapeShot, tmpBase: string): Promise<{ rate: number; channels: Float64Array[]; notes: string[] }> {
  const b = bridge!, seconds = shot.frames / 25;
  let input: AudioClip | null = null;
  const clip = shot.src.kind === 'clip' ? shot.src.clip : null;
  if (clip?.audio) {
    const tmp = `${tmpBase}_in.wav`;
    const r = await b.mixAudio({ out: tmp, seconds, parts: [{ file: clip.audio.file, at: 0, from: shot.fromFrame / 25 * clip.audio.speed, dur: seconds, gainDb: 0, fadeIn: 0, fadeOut: 0, af: clip.audio.af }] });
    if (!r.ok) throw new Error(`Couldn't read the clip's sound: ${r.error}`);
    input = readWav(await b.readFile(tmp));
  }
  return soundInWorker(input, shot.cam, seconds);
}

/** The camcorder's sound (sound.ts) in a worker. `input` null = a still (the camcorder's own noises only). */
export async function soundInWorker(input: AudioClip | null, cam: CamSettings, seconds: number): Promise<{ rate: number; channels: Float64Array[]; notes: string[] }> {
  const w: Worker = new SoundWorker();
  try {
    const r = await new Promise<FromSoundWorker>((res) => {
      w.onmessage = (e: MessageEvent<FromSoundWorker>) => res(e.data);
      w.onerror = (e) => res({ ok: false, error: e.message });
      const msg: ToSoundWorker = { rate: input?.rate ?? 48000, channels: input?.channels ?? null, cam: structuredClone(cam), seconds };
      w.postMessage(msg, input ? input.channels.map((c) => c.buffer as ArrayBuffer) : []);
    });
    if (!r.ok) throw new Error(`The camcorder sound failed: ${r.error}`);
    return { rate: r.rate, channels: r.channels, notes: r.notes };
  } finally { w.terminate(); }
}

/** The camcorder's sound for a whole export (one or more shots, joined end to end), written as a 24-bit WAV beside
 *  the video (`<name>_camcorder-sound.wav`). */
export async function makeCamSound(shots: TapeShot[], file: string, play?: TapePlay): Promise<{ wav: string; notes: string[] }> {
  const base = file.replace(/\.[^.\\/]+$/, ''), wav = `${base}_camcorder-sound.wav`;
  const parts = [];
  for (const sh of shots) parts.push(await shotSound(sh, `${base}_camcorder-sound`));
  const stereo = parts.some((p) => p.channels.length > 1), rate = parts[0].rate;
  const n = shots.reduce((a, s) => a + Math.round(s.frames / 25 * rate), 0);
  const L = new Float64Array(n), R = new Float64Array(n);
  let at = 0;
  parts.forEach((p, k) => {
    const len = Math.round(shots[k].frames / 25 * rate), l = p.channels[0], r = p.channels[stereo && p.channels.length > 1 ? 1 : 0];
    L.set(l.subarray(0, len), at); R.set(r.subarray(0, len), at); at += len;
  });
  const notes = [...new Set(parts.flatMap((p) => p.notes))];
  if (play?.plan.on) {
    // the VCR's sound follows its picture: plain play plays the tape's sound; pause and search mute it (the linear
    // head can't read at the wrong speed); blank tape gives the audio head's quiet hiss (stand-in level)
    const tl = playFrames(shots, play), per = rate / 25, m = Math.round(tl.length * per);
    const L2 = new Float64Array(m), R2 = new Float64Array(m), hiss = Math.pow(10, -50 / 20);
    let seed = 12345;
    tl.forEach((pf, o) => {
      const a = Math.round(o * per), b = Math.round((o + 1) * per);
      if (!pf.trick) { const src = Math.round(pf.tape * per); for (let k = a; k < b; k++) { L2[k] = L[src + k - a] ?? 0; R2[k] = R[src + k - a] ?? 0; } }
      else if (pf.trick.mode === 'snow') for (let k = a; k < b; k++) { seed = (seed * 1103515245 + 12345) >>> 0; const v = hiss * ((seed / 4294967296) * 2 - 1) * 1.7; L2[k] = v; R2[k] = v; }
    });
    await bridge!.writeFile(wav, writeWav({ rate, channels: [L2, R2] }, 24));
    return { wav, notes: [...notes, 'VCR playback: sound muted in pause and search, blank tape hiss'] };
  }
  await bridge!.writeFile(wav, writeWav({ rate, channels: [L, R] }, 24));
  return { wav, notes };
}

/** The on-screen display alone, as see-through RGBA pictures (768 x 576, square pixels), one per frame: every
 *  element that is on, wherever it goes, so Unity can lay the camcorder's display over the game. The autos run on
 *  `stats` (the picture's own, so the gain, zoom and fader indicators move as they would). */
export function osdFrames(cam: CamSettings, stats: ReturnType<typeof sceneStats>, frames: number, each: (f: number, rgba: Uint8ClampedArray) => void | Promise<void>) {
  const autos = new Autos(cam);
  return (async () => {
    for (let f = 0; f < frames; f++) {
      const ctl = autos.step(stats, f, frames / 25);
      const k = drawOsd(cam, { t: ctl.t, zoom: ctl.zoom, optical: ctl.optical, gainDb: ctl.gainDb, fading: ctl.fading, lowLight: ctl.lowLight }, 'all').key;
      await each(f, osdRgba(k));
    }
  })();
}
/** A key layer on the 720 x 576 grid -> 768 x 576 square-pixel RGBA (nearest sample: the dots stay hard). */
export function osdRgba(k: ReturnType<typeof drawOsd>['key']): Uint8ClampedArray {
  const W = 768, H = 576, out = new Uint8ClampedArray(W * H * 4);
  if (!k) return out;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = Math.min(W601 - 1, PIC_X0 + Math.floor((x + 0.5) * PIC_W / W)), i = y * W601 + sx, j = (y * W + x) * 4;
    if (y >= H601) continue;
    const a = k.a[i]; if (!a) continue;
    out[j] = Math.round(k.r[i] * 255); out[j + 1] = Math.round(k.g[i] * 255); out[j + 2] = Math.round(k.b[i] * 255); out[j + 3] = Math.round(a * 255);
  }
  return out;
}
