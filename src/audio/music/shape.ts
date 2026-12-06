// MUSIC tab: the six simple sliders on an instrument (MolkeFKIC, 4 Dec 2026: "easy sliders ... I'm a simple man").
// They change a copy of the instrument's own patch, the way a player would turn its few front-panel knobs: how fast it
// fades in (attack), how much it holds (sustain), how long it rings after you let go (release), how bright it is
// (filter cutoff, FM modulator level, upper partials), plus Room (the reverb send) and Tape (saturation and hiss on
// the part). 0.5 on Fade in / Sustain / Fade out / Bright is the patch exactly as programmed.
import type { Patch, Env } from './synth';

export interface Shape { attack: number; sustain: number; release: number; bright: number; tape: number }
export const SHAPE_DEFAULT: Shape = { attack: 0.5, sustain: 0.5, release: 0.5, bright: 0.5, tape: 0 };
export const SHAPE_PRESETS: { name: string; help: string; s: Partial<Shape> }[] = [
  { name: 'As built', help: 'The instrument exactly as programmed', s: { attack: 0.5, sustain: 0.5, release: 0.5, bright: 0.5 } },
  { name: 'Soft', help: 'Slower start, darker, longer tail', s: { attack: 0.7, sustain: 0.6, release: 0.65, bright: 0.35 } },
  { name: 'Punchy', help: 'Fast and bright, short tail', s: { attack: 0.2, sustain: 0.45, release: 0.3, bright: 0.65 } },
  { name: 'Short', help: 'Plucked: dies away quickly', s: { attack: 0.3, sustain: 0.1, release: 0.25 } },
  { name: 'Swell', help: 'Fades in slowly and holds', s: { attack: 0.9, sustain: 0.85, release: 0.8 } },
  { name: 'Bright', help: 'More top end', s: { bright: 0.8 } },
];

const timeK = (v: number) => Math.pow(8, (v - 0.5) * 2);           // 1/8 .. 8 x the patch's own times
const brightK = (v: number) => Math.pow(4, (v - 0.5) * 2);         // 1/4 .. 4
function env(e: Env, s: Shape): Env {
  const a = timeK(s.attack), r = timeK(s.release), k = s.sustain;
  const lv = (l: number) => (k >= 0.5 ? l + (1 - l) * (k - 0.5) * 2 : l * k * 2);
  return { ...e, times: e.times.map((t, i) => (i === 0 ? t * a : t)), levels: e.levels.map((l, i) => (i === 0 ? l : lv(l))), release: e.release * r };
}
export function shapePatch(p: Patch, s: Shape): Patch {
  if (p.kind === 'fm') {
    const carriers = new Set(({ 1: [1, 3], 2: [1, 3], 5: [1, 3, 5], 16: [1], 22: [1, 3, 4, 5], 31: [1, 2, 3, 4, 5], 32: [1, 2, 3, 4, 5, 6] } as Record<number, number[]>)[p.algorithm] ?? [1]);
    return { ...p, ops: p.ops.map((o, i) => ({ ...o, env: env(o.env, s), level: carriers.has(i + 1) ? o.level : Math.min(1, o.level * Math.sqrt(brightK(s.bright))) })) };
  }
  if (p.kind === 'ana') return { ...p, aenv: env(p.aenv, s), fenv: { ...p.fenv, times: p.fenv.times.map((t, i) => (i === 0 ? t * timeK(s.attack) : t)), release: p.fenv.release * timeK(s.release) }, cutoff: Math.min(16000, p.cutoff * brightK(s.bright)) };
  const b = (s.bright - 0.5) * 2;
  return { ...p, env: env(p.env, s), partials: p.partials.map(([k, a]) => [k, a * Math.pow(Math.max(1, k), b * 0.8)] as [number, number]) };
}
