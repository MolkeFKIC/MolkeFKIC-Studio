// EDIT mode: playing the media for the clean picture and its sound. Videos are played by the computer's own decoder
// (the graphics card's for MP4, so an OBS recording plays as it is: nothing is converted to ProRes first), one
// "deck" per clip on air, kept in step with the programme clock. The sound is played by the browser's audio engine:
// each piece of sound (project.ts soundPlan: the same pieces the export mixes) through its own level, with its fades
// and crossfades, and the line-up tone under bars. Desktop app only: files are read through fkic-media:// (only
// files you opened, see electron/main.cjs).
import { bridge } from '../desktop/bridge';
import { FPS, soundPlan, toneSpans, volAt, type Media, type Project, type SoundPart } from './project';
import { xspec } from '../chain/extras/xspec';

let opened = 0;
/** A file's address for the app's own media reader. Each player gets its own (the `n`), so a file that couldn't be
 *  read once (not opened from the app yet, moved and put back) is tried afresh next time. */
export const mediaUrl = (m: Media) => (bridge && m.path ? `fkic-media://f/${encodeURIComponent(m.path)}?n=${++opened}` : null);
/** Where PAL frame `f` of a piece of media is in its file (seconds). A 24 fps film run at 25 runs 4 % fast. */
export const mediaTime = (m: Media, f: number) => (f + 0.5) / FPS * (m.rate === 'speedup' && m.fps ? FPS / m.fps : 1);
export const mediaRate = (m: Media) => (m.rate === 'speedup' && m.fps ? FPS / m.fps : 1);

// ---------- video decks ----------
interface Deck { v: HTMLVideoElement; media: string; used: number; seeking: Promise<void> | null; want: number }
export class Decks {
  private decks = new Map<string, Deck>();
  constructor(private host: HTMLElement) {}

  /** the deck for a clip, made ready at media time t. `playing`: run on at speed from there. */
  async at(clipId: string, m: Media, t: number, playing: boolean, rate = 1): Promise<HTMLVideoElement | null> {
    const url = mediaUrl(m);
    if (!url) return null;
    let d = this.decks.get(clipId);
    if (!d || d.media !== m.id) {
      this.close(clipId);
      const v = document.createElement('video');
      v.muted = true; v.preload = 'auto'; v.playsInline = true; v.crossOrigin = 'anonymous'; v.src = url;
      v.style.display = 'none'; this.host.append(v);
      d = { v, media: m.id, used: performance.now(), seeking: null, want: -1 };
      this.decks.set(clipId, d);
      try {
        await new Promise<void>((ok, fail) => { v.onloadeddata = () => ok(); v.onerror = () => fail(new Error(`${m.name}: this computer can't play it (${v.error?.message ?? 'unknown'})`)); });
      } catch (e) { this.close(clipId); throw e; }   // a deck that failed is put away, so the next try opens the file afresh
    }
    d.used = performance.now();
    const v = d.v;
    v.playbackRate = rate;
    const frameDur = 1 / Math.max(1, m.fps ?? 25);
    if (playing) {
      // running: stay within a frame or so of the clock, else jump back in step
      if (Math.abs(v.currentTime - t) > Math.max(0.12, 2 * frameDur) || v.paused) {
        if (Math.abs(v.currentTime - t) > Math.max(0.12, 2 * frameDur)) await this.seek(d, t);
        if (v.paused) v.play().catch(() => {});
      }
      return v;
    }
    if (!v.paused) v.pause();
    if (Math.abs(v.currentTime - t) > frameDur / 2 || d.seeking) await this.seek(d, t);
    return v;
  }
  private seek(d: Deck, t: number): Promise<void> {
    d.want = t;
    if (d.seeking) return d.seeking.then(() => (Math.abs(d.v.currentTime - d.want) > 0.02 ? this.seek(d, d.want) : undefined));
    d.seeking = new Promise<void>((ok) => {
      const v = d.v;
      const done = () => { v.removeEventListener('seeked', done); clearTimeout(timer); d.seeking = null; ok(); };
      const timer = setTimeout(done, 1500);
      v.addEventListener('seeked', done);
      v.currentTime = t;
    });
    return d.seeking;
  }
  /** decks not used for a while (clips gone off air) are put away; at most `keep` stay */
  tidy(onAir: Set<string>, keep = 8) {
    const now = performance.now();
    const list = [...this.decks.entries()].sort((a, b) => b[1].used - a[1].used);
    list.forEach(([id, d], i) => { if (!onAir.has(id) && (now - d.used > 3000 || i >= keep)) this.close(id); else if (!onAir.has(id) && !d.v.paused) d.v.pause(); });
  }
  pauseAll() { for (const d of this.decks.values()) if (!d.v.paused) d.v.pause(); }
  close(id: string) { const d = this.decks.get(id); if (!d) return; d.v.pause(); d.v.removeAttribute('src'); d.v.load(); d.v.remove(); this.decks.delete(id); }
  closeAll() { for (const id of [...this.decks.keys()]) this.close(id); }
}

// ---------- sound ----------
const dbGain = (db: number) => Math.pow(10, db / 20);
/** The level of a piece of sound `t` frames into it (its fades: straight, or equal power on a crossfade). */
export function partLevel(s: SoundPart, t: number): number {
  let g = 1;
  if (s.fadeIn > 0 && t < s.fadeIn) { const u = Math.max(0, t / s.fadeIn); g *= s.inCurve ? Math.sin(u * Math.PI / 2) : u; }
  const r = s.dur - t;
  if (s.fadeOut > 0 && r < s.fadeOut) { const u = Math.max(0, r / s.fadeOut); g *= s.outCurve ? Math.sin(u * Math.PI / 2) : u; }
  // the volume line (the clip's own points and the ducking)
  if (s.vol) g *= Math.pow(10, volAt(s.vol, t) / 20);
  return g;
}

interface Voice { el: HTMLMediaElement; node: MediaElementAudioSourceNode; gain: GainNode; part: SoundPart }
export class SoundDesk {
  ctx: AudioContext | null = null;
  private voices = new Map<string, Voice>();
  private tone: { osc: OscillatorNode; gain: GainNode } | null = null;
  private timer = 0;
  private startF = 0;
  private master: GainNode | null = null;
  level = 1;

  private perfT = 0;
  /** the programme clock while playing (frames); null when stopped. It runs on the computer's steady clock (some
   *  sound devices move the sound clock in coarse steps); the sound is kept in step with it (tick). */
  clock(): number | null { return this.ctx && this.timer ? this.startF + Math.max(0, (performance.now() - this.perfT) / 1000) * FPS : null; }

  async start(p: () => Project, from: number) {
    this.ctx ??= new AudioContext({ latencyHint: 'interactive' });
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.master ??= this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.master.gain.value = this.level;
    this.startF = from; this.perfT = performance.now() + 50;
    const tick = () => this.tick(p());
    tick();
    this.timer = window.setInterval(tick, 100);
  }
  stop() {
    clearInterval(this.timer); this.timer = 0;
    for (const id of [...this.voices.keys()]) this.drop(id);
    if (this.tone) { try { this.tone.osc.stop(); } catch { /* */ } this.tone.gain.disconnect(); this.tone = null; }
  }
  private drop(id: string) {
    const v = this.voices.get(id); if (!v) return;
    v.el.pause(); v.node.disconnect(); v.gain.disconnect(); v.el.removeAttribute('src'); v.el.load();
    this.voices.delete(id);
  }
  /** every 100 ms: start what is due in the next half second, follow levels, stop what has ended */
  private tick(p: Project) {
    const ctx = this.ctx!, now = this.clock();
    if (now === null) return;
    const parts = soundPlan(p, Math.max(0, Math.floor(now) - 2), Math.ceil(now + 0.6 * FPS));
    const live = new Set<string>();
    for (const s of parts) {
      const id = s.clip.id;
      live.add(id);
      const url = mediaUrl(s.media);
      if (!url) continue;
      let v = this.voices.get(id);
      if (!v) {
        const el = s.media.kind === 'video' ? document.createElement('video') : new Audio();
        el.preload = 'auto'; el.crossOrigin = 'anonymous'; el.src = url;
        const node = ctx.createMediaElementSource(el), gain = ctx.createGain();
        gain.gain.value = 0;
        node.connect(gain).connect(this.master!);
        v = { el, node, gain, part: s }; this.voices.set(id, v);
      }
      v.part = s;
      const rate = mediaRate(s.media);
      const t = now - s.at;                                    // frames into this piece
      const want = (s.from + Math.max(0, t)) / FPS * rate;
      if (t >= -1 && t < s.dur) {
        if (v.el.paused) {
          const lead = Math.max(0, -t) / FPS;                 // starts a moment from now
          v.el.currentTime = (s.from) / FPS * rate - 0 + Math.max(0, t) / FPS * rate;
          v.el.playbackRate = rate;
          window.setTimeout(() => v!.el.play().catch(() => {}), lead * 1000);
        } else if (Math.abs(v.el.currentTime - want) > 0.08) v.el.currentTime = want;   // drifted: back in step
        // its level over the next 150 ms: the fades as a short ramp
        const g = dbGain(s.gainDb), at = ctx.currentTime;
        v.gain.gain.cancelScheduledValues(at);
        v.gain.gain.setValueAtTime(g * partLevel(s, Math.max(0, t)), at);
        v.gain.gain.linearRampToValueAtTime(g * partLevel(s, Math.max(0, t + 0.15 * FPS)), at + 0.15);
      } else if (t >= s.dur && !v.el.paused) v.el.pause();
    }
    for (const id of [...this.voices.keys()]) if (!live.has(id)) this.drop(id);
    // line-up tone under bars and the test card (1 kHz, -18 dBFS)
    const toneOn = toneSpans(p).some(([a, b]) => now >= a && now < b);
    if (toneOn && !this.tone) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = xspec.num('X.lineup_tone'); gain.gain.value = dbGain(xspec.v('X.lineup_tone', 'dbfs'));
      osc.connect(gain).connect(this.master!); osc.start(); this.tone = { osc, gain };
    } else if (!toneOn && this.tone) { this.tone.osc.stop(); this.tone.gain.disconnect(); this.tone = null; }
  }
}
