// SOUND tab: the modern comforts on a clip or the finished mix (MolkeFKIC, 4 Dec 2026). These are APP EXTRAS, not period
// kit, and none of them runs inside a period chain: clean-up, EQ and room go on a clip before it reaches a track, the
// volume line after the clip's fades, and loudness on the finished export after any chain. Plain signal processing,
// no AI. All deterministic. Off by default, so a session without them sounds exactly as before.
import { butter, runAll, Biquad, highPass } from './dsp';
import { peq, shelf, reverb, ReverbOpts } from './music/fx';

const SR = 48000;

export type EqName = 'none' | 'radio-voice' | 'phone' | 'warm' | 'bright' | 'thin';
export type RoomName = 'none' | 'small-pub' | 'big-room' | 'hall' | 'plate';
export interface ClipFx { clean?: boolean; eq?: EqName; room?: RoomName }

export const EQ_NAMES: Record<EqName, string> = {
  none: 'None', 'radio-voice': 'Radio voice (clear, forward)', phone: 'Telephone line (300-3,400 Hz)',
  warm: 'Warm (more low, softer top)', bright: 'Bright (more top)', thin: 'Thin (no bass, like a small speaker)',
};
export const ROOM_NAMES: Record<RoomName, string> = {
  none: 'None (dry)', 'small-pub': 'Small pub', 'big-room': 'Big room', hall: 'Hall', plate: 'Plate (studio reverb)',
};
const ROOMS: Record<Exclude<RoomName, 'none'>, { o: ReverbOpts; wet: number }> = {
  'small-pub': { o: { type: 'room', size: 0.55, decayS: 0.7, damp: 0.45, predelayMs: 6 }, wet: 0.35 },
  'big-room': { o: { type: 'room', size: 0.85, decayS: 1.3, damp: 0.4, predelayMs: 12 }, wet: 0.35 },
  hall: { o: { type: 'hall', size: 1.0, decayS: 2.4, damp: 0.3, predelayMs: 25 }, wet: 0.35 },
  plate: { o: { type: 'plate', size: 0.8, decayS: 1.8, damp: 0.2, predelayMs: 10 }, wet: 0.3 },
};

/** Hum (50 Hz and its first harmonics), rumble below 70 Hz, and hiss in the pauses (a gentle gate set from the
 *  quietest tenth of the clip, only when the clip has pauses). Works in place. */
export function cleanUp(chs: Float64Array[]) {
  for (const c of chs) {
    runAll([...butter('high', SR, 70, 4), ...[50, 100, 150, 200, 250].map((f) => peq(SR, f, 25, -30))], c);
  }
  // after the filters, the quietest 10 % of 20 ms blocks (over all channels) sets the noise floor
  const blk = Math.round(0.02 * SR), n = chs[0].length, levels: number[] = [];
  for (let s = 0; s + blk <= n; s += blk) {
    let e = 0; for (const c of chs) for (let i = s; i < s + blk; i++) e += c[i] * c[i];
    levels.push(Math.sqrt(e / (blk * chs.length)));
  }
  const sorted = levels.slice().sort((a, b) => a - b);
  const floor = sorted.length ? sorted[Math.floor(sorted.length * 0.1)] : 0;
  const loud = sorted.length ? sorted[Math.floor(sorted.length * 0.9)] : 0;
  // no pauses to clean (a steady sound: the loud blocks are within 20 dB of the quiet ones): leave the level alone
  if (!(floor > 1e-6) || loud < floor * 10) return;
  // gate: 15 dB down when the level stays under 2x the floor; 5 ms to open, 150 ms to close
  const thr = floor * 2, a = Math.exp(-1 / (0.005 * SR)), r = Math.exp(-1 / (0.15 * SR)), depth = 10 ** (-15 / 20);
  let env = 0, g = 1;
  for (let i = 0; i < n; i++) {
    let p = 0; for (const c of chs) p = Math.max(p, Math.abs(c[i]));
    env = p > env ? 0.9 * env + 0.1 * p : 0.9995 * env + 0.0005 * p;
    const want = env > thr ? 1 : depth;
    g = want > g ? a * g + (1 - a) * want : r * g + (1 - r) * want;
    for (const c of chs) c[i] *= g;
  }
}

export function eq(chs: Float64Array[], name: EqName) {
  const make = (): Biquad[] => {
    switch (name) {
      case 'radio-voice': return [highPass(SR, 110, 0.707), shelf(SR, 220, -2, false), peq(SR, 3000, 0.9, 3.5), shelf(SR, 10000, -2, true)];
      case 'phone': return [...butter('high', SR, 300, 4), ...butter('low', SR, 3400, 4), peq(SR, 1500, 1, 3)];
      case 'warm': return [shelf(SR, 200, 3, false), shelf(SR, 6000, -3, true)];
      case 'bright': return [shelf(SR, 5000, 4, true)];
      case 'thin': return [...butter('high', SR, 400, 4), shelf(SR, 6000, -2, true)];
      default: return [];
    }
  };
  for (const c of chs) runAll(make(), c);
}

/** Room: the reverb from the music engine, mixed under the dry sound. Returns new (longer) channels. */
export function room(chs: Float64Array[], name: RoomName): Float64Array[] {
  if (name === 'none') return chs;
  const r = ROOMS[name], mono = new Float64Array(chs[0].length);
  for (const c of chs) for (let i = 0; i < mono.length; i++) mono[i] += c[i] / chs.length;
  const [wl, wr] = reverb(mono, r.o);
  return chs.map((c, k) => { const o = new Float64Array(wl.length); o.set(c); const w = k ? wr : wl; for (let i = 0; i < o.length; i++) o[i] += w[i] * r.wet * 4; return o; });
}

export function applyClipFx(chs: Float64Array[], fx: ClipFx): Float64Array[] {
  if (fx.clean) cleanUp(chs);
  if (fx.eq && fx.eq !== 'none') eq(chs, fx.eq);
  return fx.room && fx.room !== 'none' ? room(chs, fx.room) : chs;
}

/** The volume line: points [seconds into the clip, dB], straight lines between, flat before the first and after the last. */
export function applyEnvelope(chs: Float64Array[], pts: [number, number][]) {
  if (!pts.length) return;
  const p = pts.slice().sort((a, b) => a[0] - b[0]);
  const n = chs[0].length;
  let k = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    while (k < p.length - 1 && p[k + 1][0] <= t) k++;
    let db: number;
    if (t <= p[0][0]) db = p[0][1];
    else if (k >= p.length - 1) db = p[p.length - 1][1];
    else { const [t0, d0] = p[k], [t1, d1] = p[k + 1]; db = d0 + (d1 - d0) * (t - t0) / Math.max(1e-9, t1 - t0); }
    const g = 10 ** (db / 20);
    for (const c of chs) c[i] *= g;
  }
}

// ---------- loudness (ITU-R BS.1770-4 / EBU R128 integrated loudness, LUFS) ----------
/** The K-weighting filter at 48 kHz (the coefficients printed in BS.1770). */
const kWeight = () => [new Biquad(1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585),
  new Biquad(1.0, -2.0, 1.0, -1.99004745483398, 0.99007225036621)];
/** Integrated loudness in LUFS (gated at -70 LUFS absolute and -10 LU relative). -Infinity for silence. */
export function loudness(chs: Float64Array[]): number {
  const n = chs[0]?.length ?? 0, blk = Math.round(0.4 * SR), hop = Math.round(0.1 * SR);
  if (n < blk) return -Infinity;
  const sq = chs.slice(0, 2).map((c) => { const x = c.slice(); runAll(kWeight(), x); for (let i = 0; i < x.length; i++) x[i] *= x[i]; return x; });
  // running sums per channel
  const cum = sq.map((x) => { const s = new Float64Array(x.length + 1); for (let i = 0; i < x.length; i++) s[i + 1] = s[i] + x[i]; return s; });
  const z: number[] = [];
  for (let s = 0; s + blk <= n; s += hop) { let e = 0; for (const c of cum) e += (c[s + blk] - c[s]) / blk; z.push(e); }
  const lk = (e: number) => -0.691 + 10 * Math.log10(Math.max(e, 1e-20));
  const abs = z.filter((e) => lk(e) > -70);
  if (!abs.length) return -Infinity;
  const relGate = lk(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const rel = abs.filter((e) => lk(e) > relGate);
  return lk(rel.reduce((a, b) => a + b, 0) / Math.max(1, rel.length));
}

export type LoudTarget = 'as-is' | 'youtube' | 'game';
export const LOUD_TARGETS: Record<LoudTarget, { name: string; lufs: number | null; ceilingDb: number }> = {
  'as-is': { name: 'As it is', lufs: null, ceilingDb: 0 },
  youtube: { name: 'YouTube (-14 LUFS)', lufs: -14, ceilingDb: -1 },
  // a stand-in house level for the game's sounds (quieter, so the game's own mixer has room): app choice, not a standard
  game: { name: 'Game (-18 LUFS)', lufs: -18, ceilingDb: -1 },
};

/** Bring the mix to the target loudness, then keep peaks under the ceiling with a gentle look-ahead limiter (5 ms
 *  look-ahead, 80 ms release). Returns new channels and what was done. */
export function toLoudness(chs: Float64Array[], target: LoudTarget): { chs: Float64Array[]; fromLufs: number; gainDb: number; limitedDb: number } {
  const t = LOUD_TARGETS[target], from = loudness(chs);
  if (t.lufs === null || !Number.isFinite(from)) return { chs, fromLufs: from, gainDb: 0, limitedDb: 0 };
  const gainDb = t.lufs - from, g = 10 ** (gainDb / 20), ceil = 10 ** (t.ceilingDb / 20);
  const out = chs.map((c) => c.map((v) => v * g));
  const n = out[0].length, la = Math.round(0.005 * SR), rel = Math.exp(-1 / (0.08 * SR));
  // gain each sample needs, then the minimum over the look-ahead window, then a smooth release
  const need = new Float64Array(n);
  for (let i = 0; i < n; i++) { let p = 0; for (const c of out) p = Math.max(p, Math.abs(c[i])); need[i] = p > ceil ? ceil / p : 1; }
  let worst = 1, gcur = 1;
  const dq: number[] = []; // monotonic deque of indices for the sliding minimum over [i, i+la]
  for (let i = 0, j = 0; i < n; i++) {
    for (; j <= Math.min(n - 1, i + la); j++) { while (dq.length && need[dq[dq.length - 1]] >= need[j]) dq.pop(); dq.push(j); }
    while (dq[0] < i) dq.shift();
    const want = need[dq[0]];
    gcur = want < gcur ? want : rel * gcur + (1 - rel) * want;
    // never above what this sample itself needs (keeps the ceiling exact)
    const gg = Math.min(gcur, need[i]);
    worst = Math.min(worst, gg);
    for (const c of out) c[i] *= gg;
  }
  return { chs: out, fromLufs: from, gainDb, limitedDb: 20 * Math.log10(worst) };
}
