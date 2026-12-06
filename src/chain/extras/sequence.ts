// TV Chain extra: start-up and closedown builder. A list of items (black, colour bars, the test card, a station
// clock, a caption page) with their lengths and line-up tone, made as signal-generator pictures (they enter after
// the camera, like the real station's generators) and run through the current look. Our own designs throughout:
// no real station's card, clock or ident is copied.
import { Planes, planes } from '../planes';
import { W601, H601 } from '../pal';
import { PIC_X0, PIC_W } from '../camera';
import { colourBars, testCard } from '../signals';
import { KeyPlanes, CaptionSource, captionAt, keyIn } from './caption';
import { xspec } from './xspec';

export type ItemKind = 'black' | 'bars75' | 'bars100' | 'testcard' | 'clock';
export const ITEM_KINDS: [ItemKind, string][] = [['black', 'Black'], ['bars75', 'Colour bars 75 %'], ['bars100', 'Colour bars 100 %'], ['testcard', 'Test card'], ['clock', 'Station clock']];
export type ClockFace = 'black' | 'blue' | 'grey';

export interface SeqItem {
  kind: ItemKind;
  seconds: number;
  tone: boolean;                 // 1 kHz line-up tone under this item (X.lineup_tone)
  clock?: { time: string; face: ClockFace; sweep: boolean };   // time = the clock's time when the item starts, "HH:MM:SS"
  caption?: string;              // name of a loaded caption keyed on top
}
export interface Sequence { name: string; items: SeqItem[] }

export const newItem = (kind: ItemKind): SeqItem => ({
  kind, seconds: kind === 'clock' ? 30 : kind === 'black' ? 3 : 20, tone: kind === 'bars75' || kind === 'bars100' || kind === 'testcard',
  ...(kind === 'clock' ? { clock: { time: '17:59:30', face: 'blue' as ClockFace, sweep: true } } : {}),
});
/** A start-up to begin from: black, bars with tone, the card with tone, the clock running up to the hour. */
export const SAMPLE: Sequence = { name: 'Start-up', items: [
  { ...newItem('black'), seconds: 3 }, { ...newItem('bars75'), seconds: 10 }, { ...newItem('testcard'), seconds: 20 },
  { kind: 'clock', seconds: 30, tone: false, clock: { time: '17:59:30', face: 'blue', sweep: true } }] };

export const FPS = 25;
export const totalFrames = (s: Sequence) => s.items.reduce((a, it) => a + Math.max(1, Math.round(it.seconds * FPS)), 0);
/** The item at frame f and the time into it (seconds). */
export function itemAt(s: Sequence, f: number): { item: SeqItem; index: number; t: number } | null {
  let start = 0;
  for (let i = 0; i < s.items.length; i++) {
    const n = Math.max(1, Math.round(s.items[i].seconds * FPS));
    if (f < start + n) return { item: s.items[i], index: i, t: (f - start) / FPS };
    start += n;
  }
  return null;
}

const parseTime = (t: string) => { const [h = 0, m = 0, s = 0] = t.split(':').map(Number); return ((h || 0) * 3600 + (m || 0) * 60 + (s || 0)); };
const FACES: Record<ClockFace, [number, number, number]> = { black: [0, 0, 0], blue: [0, 0, 0.42], grey: [0.22, 0.22, 0.22] };

/** The station clock (our own design) at time `secs` past midnight, R'G'B' on the 601 grid. Round on a 4:3 screen
 *  (non-square samples), 4 x 4 supersampled so edges are smooth like a camera shot of a real clock. */
export function clockPicture(secs: number, face: ClockFace = 'blue', sweep = true, rowParity?: 0 | 1, into?: Planes): Planes {
  const p = into ?? planes(W601, H601);
  const bg = FACES[face];
  const cx = PIC_X0 + PIC_W / 2, cy = H601 / 2, par = 128 / 117, R = 220;
  const sec = sweep ? secs % 60 : Math.floor(secs % 60);
  const ang = (frac: number) => frac * 2 * Math.PI;                      // 0 = 12 o'clock, clockwise
  const hands = [
    { a: ang(((secs / 3600) % 12) / 12), len: 0.55, w: 9, c: [1, 1, 1] },
    { a: ang(((secs / 60) % 60) / 60), len: 0.85, w: 6, c: [1, 1, 1] },
    { a: ang(sec / 60), len: 0.92, w: 2.2, c: [1, 1, 0] },               // yellow, one of the caption machine's keys
  ];
  const seg = (x: number, y: number, a: number, len: number, w: number, back = 0.12) => {
    const dx = Math.sin(a), dy = -Math.cos(a);
    const t = Math.max(-back * R, Math.min(len * R, x * dx + y * dy));
    return Math.hypot(x - t * dx, y - t * dy) < w / 2;
  };
  const shade = (x: number, y: number): [number, number, number] => {
    const d = Math.hypot(x, y);
    if (d > R + 6) return bg;
    if (d > R) return [0.75, 0.75, 0.75];                               // rim
    for (let k = hands.length - 1; k >= 0; k--) if (seg(x, y, hands[k].a, hands[k].len, hands[k].w)) return hands[k].c as [number, number, number];
    if (d < 7) return [1, 1, 0];
    // batons: 12 marks, the four quarters longer
    const a = (Math.atan2(x, -y) + 2 * Math.PI) % (2 * Math.PI), k = Math.round(a / (Math.PI / 6)) % 12;
    const along = d, across = Math.abs(d * Math.sin(a - k * Math.PI / 6));
    const long = k % 3 === 0;
    if (along > R * (long ? 0.74 : 0.82) && along < R * 0.95 && across < (long ? 6 : 3.5)) return [0.9, 0.9, 0.9];
    return bg;
  };
  const S = 4;
  for (let y = 0; y < H601; y++) {
    if (rowParity !== undefined && (y & 1) !== rowParity) continue;
    for (let x = 0; x < W601; x++) {
      const i = y * W601 + x;
      if (x < PIC_X0 || x >= PIC_X0 + PIC_W) { p.r[i] = 0; p.g[i] = 0; p.b[i] = 0; continue; }
      const fx = (x - cx) * par, fy = y - cy;
      if (Math.hypot(fx, fy) > R + 9) { p.r[i] = bg[0]; p.g[i] = bg[1]; p.b[i] = bg[2]; continue; }
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const c = shade(fx + (sx + 0.5 - S / 2) / S * par, fy + (sy + 0.5 - S / 2) / S);
        r += c[0]; g += c[1]; b += c[2];
      }
      p.r[i] = r / (S * S); p.g[i] = g / (S * S); p.b[i] = b / (S * S);
    }
  }
  return p;
}

const cache = new Map<string, Planes>();
const still = (k: string, make: () => Planes) => { let p = cache.get(k); if (!p) { p = make(); cache.set(k, p); } return p; };

/** The R'G'B' picture of the sequence at PAL frame f (both fields; a clock's second field is 20 ms later). */
export function sequenceFrame(s: Sequence, f: number, captions: Map<string, CaptionSource>): Planes {
  const at = itemAt(s, f);
  let p: Planes;
  if (!at) p = planes(W601, H601);
  else {
    const it = at.item;
    if (it.kind === 'clock') {
      const c = it.clock ?? { time: '18:00:00', face: 'blue' as ClockFace, sweep: true };
      const t0 = parseTime(c.time) + at.t;
      p = clockPicture(t0, c.face, c.sweep, 0);
      clockPicture(t0 + 0.02, c.face, c.sweep, 1, p);
    } else if (it.kind === 'black') p = planes(W601, H601);
    else {
      const k = it.kind;
      const base = still(k, () => k === 'testcard' ? testCard() : colourBars(k === 'bars100' ? 100 : 75));
      p = { w: base.w, h: base.h, r: base.r.slice(), g: base.g.slice(), b: base.b.slice() };
    }
    const cap = it.caption ? captions.get(it.caption) : undefined;
    if (cap) keyIn(p, captionAt(cap, Math.round(at.t * FPS)) as KeyPlanes);
  }
  return p;
}

/** The sound track: line-up tone under the items that have it, silence elsewhere. 48 kHz 16-bit stereo WAV. */
export function sequenceWav(s: Sequence, rate = 48000): Uint8Array {
  const hz = xspec.num('X.lineup_tone'), amp = Math.pow(10, xspec.v('X.lineup_tone', 'dbfs') / 20);
  const frames = totalFrames(s), n = Math.round(frames / FPS * rate);
  const buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
  const w = (o: number, t: string) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 2, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 4, true);
  let start = 0;
  for (const it of s.items) {
    const len = Math.round(Math.max(1, Math.round(it.seconds * FPS)) / FPS * rate);
    if (it.tone) {
      const ramp = Math.round(0.005 * rate); // 5 ms ramps: no clicks at the cuts
      for (let i = 0; i < len && start + i < n; i++) {
        const env = Math.min(1, i / ramp, (len - 1 - i) / ramp);
        const x = Math.round(32767 * amp * env * Math.sin(2 * Math.PI * hz * i / rate));
        v.setInt16(44 + (start + i) * 4, x, true); v.setInt16(46 + (start + i) * 4, x, true);
      }
    }
    start += len;
  }
  return new Uint8Array(buf);
}
