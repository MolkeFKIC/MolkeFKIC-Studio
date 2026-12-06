// DVE helpers (3 Dec 2026, MolkeFKIC's stages 1-2): things that make the tab quicker to drive. None of them draws
// anything: ease helpers and behaviours only WRITE ORDINARY KEYFRAMES (the kind an operator could punch into the
// period machine by hand), so whatever they make is still something the machine could do. The rest sort the
// library and pick which sliders to show.
import { ChannelState, DvePreset, IDENTITY, Keyframe, STATE_KEYS } from './types';
import { filled, stateAt } from './keys';

type P = keyof ChannelState;
const TAU = 2 * Math.PI;

// ---------- what an effect is for (the library's "job" filter) ----------
export type Job = 'transition' | 'on' | 'off' | 'loop' | 'caption' | 'overlay' | 'look';
export const JOBS: [Job, string][] = [
  ['transition', 'Transitions (A to B)'], ['on', 'Moves on'], ['off', 'Moves off'], ['loop', 'Loops (idents, emblems)'],
  ['caption', 'Captions and straps'], ['overlay', 'See-through (overlays)'], ['look', 'Picture looks'],
];
const visible = (s: ChannelState) => s.opacity > 0.05 && s.size > 0.05 && Math.abs(s.ax) > 0.03 && Math.abs(s.ay) > 0.03
  && Math.abs(s.x) < 8 * Math.max(1, s.size) && Math.abs(s.y) < 6 * Math.max(1, s.size) && s.z < 100 && s.warp < 0.97;
export function jobsOf(p: DvePreset): Job[] {
  const j = new Set<Job>();
  if (p.kind === 'transition') j.add('transition');
  if (/caption|strap/i.test(p.category)) j.add('caption');
  if (/loop|ident/i.test(p.category) || /loop/i.test(p.id)) j.add('loop');
  if (p.bg === 'none' && p.channels.length) j.add('overlay');
  if (/effects|tints|wash/i.test(p.category)) j.add('look');
  const c = p.channels[0];
  if (c && p.kind !== 'transition') {
    const s0 = stateAt(c.keys, 0), s1 = stateAt(c.keys, 1);
    if (!visible(s0) && visible(s1)) j.add('on');
    if (visible(s0) && !visible(s1)) j.add('off');
  }
  return [...j];
}

// ---------- which sliders this effect actually uses ----------
/** Every property that is not at its normal value somewhere, or changes between keys, on any channel. */
export function usedProps(p: DvePreset): Set<P> {
  const used = new Set<P>();
  for (const c of p.channels) {
    const full = filled(c.keys);
    for (const k of STATE_KEYS) {
      if (full.some((s) => s[k] !== IDENTITY[k]) || full.some((s) => s[k] !== full[0][k])) used.add(k);
    }
  }
  // the border colour goes with the border, the shadow's place with the shadow, the wash colour with the wash
  if (used.has('border')) { used.add('borderR'); used.add('borderG'); used.add('borderB'); }
  if (used.has('shadow')) { used.add('shadowX'); used.add('shadowY'); used.add('shadowSoft'); }
  if (used.has('light')) { used.add('lightAz'); used.add('lightEl'); }
  return used;
}

// ---------- ease helpers: overshoot, bounce, settle (write keys between key i and key i + 1) ----------
export type Ease = 'overshoot' | 'bounce' | 'settle' | 'gentle';
export const EASES: [Ease, string, string][] = [
  ['overshoot', 'Overshoot', 'Goes a little past the next key and comes back to it, like a swung arm.'],
  ['bounce', 'Bounce', 'Lands on the next key and bounces twice, smaller each time.'],
  ['settle', 'Settle', 'Arrives, wobbles either side of the next key and settles.'],
  ['gentle', 'Gentle start and stop', 'Smooth paths into and out of the next key, with a stop dead on it (Break).'],
];
/** Adds the extra keyframes for an ease between key `i` and the next. Returns false when there is no next key. */
export function applyEase(keys: Keyframe[], i: number, kind: Ease): boolean {
  const a = keys[i], b = keys[i + 1];
  if (!a || !b) return false;
  const full = filled(keys), A = full[i], B = full[i + 1];
  const changing = STATE_KEYS.filter((k) => A[k] !== B[k]);
  const at = (frac: number) => a.t + (b.t - a.t) * frac;
  const past = (amount: number) => { const s: Partial<ChannelState> = { ...B }; for (const k of changing) s[k] = B[k] + (B[k] - A[k]) * amount; return s; };
  const toward = (amount: number) => { const s: Partial<ChannelState> = { ...B }; for (const k of changing) s[k] = B[k] - (B[k] - A[k]) * amount; return s; };
  const add: Keyframe[] = [];
  if (kind === 'gentle') { a.path = 'smooth'; b.brk = true; return true; }
  if (kind === 'overshoot') {
    add.push({ t: at(0.72), path: 'smooth', s: past(0.12) });
    b.brk = true;
  } else if (kind === 'bounce') {
    // falls in a straight-ish line, lands, rebounds 22% then 7% of the way back
    a.path = 'smooth';
    const land1 = 0.55, up1 = 0.7, land2 = 0.82, up2 = 0.9;
    add.push({ t: at(land1), path: 'smooth', brk: true, s: { ...B } });
    add.push({ t: at(up1), path: 'smooth', brk: true, s: toward(0.22) });
    add.push({ t: at(land2), path: 'smooth', brk: true, s: { ...B } });
    add.push({ t: at(up2), path: 'smooth', brk: true, s: toward(0.07) });
    b.brk = true;
  } else if (kind === 'settle') {
    add.push({ t: at(0.6), path: 'smooth', s: past(0.1) });
    add.push({ t: at(0.75), path: 'smooth', s: past(-0.05) });
    add.push({ t: at(0.88), path: 'smooth', s: past(0.02) });
    b.brk = true;
  }
  keys.push(...add);
  keys.sort((p, q) => p.t - q.t);
  return true;
}

// ---------- behaviours: write keys for the whole length (Apple Motion's idea, done with period keyframes) ----------
export type Behaviour = 'spin' | 'drift' | 'wobble' | 'pulse' | 'orbit' | 'tumble';
export const BEHAVIOURS: [Behaviour, string, string][] = [
  ['spin', 'Keep spinning', 'Spins flat round and round: amount = turns over the whole effect.'],
  ['tumble', 'Keep tumbling', 'Turns over and over like a coin: amount = turns over the whole effect.'],
  ['drift', 'Drift', 'Slides steadily across: amount = units travelled (8 = one screen width).'],
  ['wobble', 'Wobble', 'Rocks gently from side to side: amount = how far (degrees).'],
  ['pulse', 'Pulse', 'Grows and shrinks like a heartbeat: amount = how much bigger (0.1 = 10%).'],
  ['orbit', 'Orbit', 'Circles round its place: amount = the circle\'s radius (units).'],
];
/** Adds a behaviour on top of what the channel already does, as keys spread through the effect.
 *  `cycles` = how many times a wobble, pulse or orbit repeats over the effect. */
export function applyBehaviour(keys: Keyframe[], kind: Behaviour, amount: number, cycles = 2): Keyframe[] {
  const full = filled(keys);
  const steady = kind === 'spin' || kind === 'tumble' || kind === 'drift';
  // sample points: 8 a cycle for the waves (Catmull-Rom through them is very close to a sine), the ends for steady ones
  const n = steady ? Math.max(13, Math.ceil(Math.abs(amount) * 8) + 1) : Math.max(2, Math.round(cycles * 8) + 1);
  const ts = new Set<number>(keys.map((k) => k.t));
  for (let i = 0; i < n; i++) ts.add(i / (n - 1));
  const times = [...ts].sort((a, b) => a - b);
  const out: Keyframe[] = times.map((t) => {
    const base = stateAt(keys, t, full), own = keys.find((k) => k.t === t);
    const s: Partial<ChannelState> = { ...base };
    const ph = t * cycles * TAU;
    if (kind === 'spin') s.rz = base.rz + amount * t;
    else if (kind === 'tumble') s.rx = base.rx + amount * t;
    else if (kind === 'drift') s.x = base.x + amount * t;
    else if (kind === 'wobble') s.rz = base.rz + (amount / 360) * Math.sin(ph);
    else if (kind === 'pulse') s.size = base.size * (1 + amount * (0.5 - 0.5 * Math.cos(ph)));
    else if (kind === 'orbit') { s.x = base.x + amount * Math.sin(ph); s.y = base.y + amount * (Math.cos(ph) - 1); }
    return { t, path: steady ? 'linear' : (own?.path === 'hold' ? 'hold' : 'smooth'), s };
  });
  if (steady) out.forEach((k) => (k.path = 'linear'));
  return out;
}
