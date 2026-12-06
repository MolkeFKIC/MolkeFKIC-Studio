// MUSIC: the instrument sounds (patches). All our own, programmed in the way the period's players programmed their
// machines: FM electric pianos, basses, brass and bells (the DX7 family's method); analogue brass, strings, pads,
// basses and leads (the Juno / Jupiter / Prophet / Minimoog family's method); additive organ, choir and whistle.
// No factory patch data is copied. Change or add patches here; the library and the editor list them by name.
import type { Patch, Env, FmPatch, AnaPatch, AddPatch } from './synth';

const env = (times: number[], levels: number[], sustain: number, release: number, curve: Env['curve'] = 'exp'): Env => ({ times, levels, sustain, release, curve });
const fm = (name: string, algorithm: number, feedback: number, gain: number, ops: FmPatch['ops']): FmPatch => ({ kind: 'fm', name, algorithm, feedback, gain, ops });
const ana = (name: string, o: Omit<AnaPatch, 'kind' | 'name'>): AnaPatch => ({ kind: 'ana', name, ...o });
const add = (name: string, o: Omit<AddPatch, 'kind' | 'name'>): AddPatch => ({ kind: 'add', name, ...o });
const op = (ratio: number, level: number, e: Env, extra: Partial<FmPatch['ops'][0]> = {}) => ({ ratio, level, env: e, ...extra });

export const PATCHES: Record<string, Patch> = {};
const put = (p: Patch) => { PATCHES[p.name] = p; };

// ---------- FM (6-operator) ----------
// Tine electric piano: two stacks, a 1:1 body and a high 'tine' modulator that dies fast (algorithm 5 layout)
put(fm('FM Tine Piano', 5, 0.3, 0.9, [
  op(1, 0.9, env([0.002, 1.8, 2.5], [1, 0.35, 0.0], 1, 0.35), { velSens: 0.6, keyScale: 0.3 }),
  op(1, 0.35, env([0.002, 1.2], [1, 0.2], 1, 0.3), { velSens: 0.9, keyScale: 0.5 }),
  op(1, 0.5, env([0.002, 1.5, 2.2], [1, 0.3, 0], 1, 0.3), { detune: 4, velSens: 0.5 }),
  op(14, 0.22, env([0.001, 0.12], [1, 0], 1, 0.05), { velSens: 1, keyScale: 1 }),
  op(1, 0.25, env([0.002, 1.6], [1, 0.25], 1, 0.3), { detune: -3, velSens: 0.6 }),
  op(1, 0.12, env([0.002, 0.6], [1, 0.1], 1, 0.2), { velSens: 0.8 }),
]));
// Slap-style FM bass: one carrier, three modulators (algorithm 16), fast decaying brightness
put(fm('FM Slap Bass', 16, 0.45, 1.0, [
  op(1, 1, env([0.001, 0.9, 1.5], [1, 0.6, 0], 1, 0.08), { velSens: 0.4 }),
  op(1, 0.55, env([0.001, 0.25], [1, 0.15], 1, 0.06), { velSens: 0.9 }),
  op(3, 0.25, env([0.001, 0.08], [1, 0.0], 1, 0.05), { velSens: 1 }),
  op(1, 0.2, env([0.001, 0.3], [1, 0.1], 1, 0.05)),
  op(0.5, 0.3, env([0.001, 0.2], [1, 0.05], 1, 0.05)),
  op(1, 0.3, env([0.001, 0.15], [1, 0], 1, 0.05)),
]));
// FM brass: the modulator's level rises with the attack (the classic slow-bloom brass), algorithm 22
put(fm('FM Brass', 22, 0.55, 0.85, [
  op(1, 0.9, env([0.04, 0.3], [1, 0.85], 1, 0.18), { velSens: 0.4 }),
  op(1, 0.45, env([0.08, 0.4], [1, 0.7], 1, 0.15), { velSens: 0.8 }),
  op(1, 0.8, env([0.05, 0.3], [1, 0.85], 1, 0.18), { detune: 6 }),
  op(1, 0.8, env([0.05, 0.3], [1, 0.85], 1, 0.18), { detune: -6 }),
  op(0.5, 0.35, env([0.05, 0.3], [1, 0.8], 1, 0.18)),
  op(1, 0.4, env([0.09, 0.5], [1, 0.75], 1, 0.15), { velSens: 0.9 }),
]));
put(fm('FM Bells', 5, 0, 0.7, [
  op(1, 0.8, env([0.001, 3.5], [1, 0], 1, 1.5), { velSens: 0.5 }),
  op(3.5, 0.45, env([0.001, 2.0], [1, 0], 1, 1.0), { velSens: 0.8 }),
  op(2, 0.5, env([0.001, 2.5], [1, 0], 1, 1.2), { detune: 3 }),
  op(5.19, 0.3, env([0.001, 1.2], [1, 0], 1, 0.8)),
  op(1, 0.3, env([0.001, 4], [1, 0], 1, 2)),
  op(7.07, 0.2, env([0.001, 0.8], [1, 0], 1, 0.5)),
]));
put(fm('FM Marimba', 5, 0, 0.9, [
  op(1, 0.9, env([0.001, 0.45], [1, 0], 1, 0.2), { velSens: 0.5 }),
  op(4, 0.3, env([0.001, 0.05], [1, 0], 1, 0.03), { velSens: 0.9 }),
  op(1, 0, env([0.001, 0.1], [0, 0], 1, 0.1)), op(1, 0, env([0.001, 0.1], [0, 0], 1, 0.1)),
  op(1, 0, env([0.001, 0.1], [0, 0], 1, 0.1)), op(1, 0, env([0.001, 0.1], [0, 0], 1, 0.1)),
]));
put(fm('FM Glass Pad', 31, 0.2, 0.55, [
  op(1, 0.6, env([0.6, 1], [1, 0.8], 1, 1.4)), op(2, 0.35, env([0.8, 1], [1, 0.7], 1, 1.4), { detune: 7 }),
  op(1, 0.5, env([0.7, 1], [1, 0.8], 1, 1.5), { detune: -7 }), op(4, 0.15, env([1, 1], [1, 0.6], 1, 1.2)),
  op(1, 0.45, env([0.9, 1], [1, 0.8], 1, 1.6), { detune: 2 }), op(3, 0.25, env([0.5, 1.5], [1, 0.5], 1, 1.2)),
]));
put(fm('FM Clav', 1, 0.6, 0.8, [
  op(1, 0.9, env([0.001, 0.3, 1], [1, 0.4, 0], 1, 0.05), { velSens: 0.6 }), op(3, 0.4, env([0.001, 0.15], [1, 0.1], 1, 0.05), { velSens: 1 }),
  op(1, 0.6, env([0.001, 0.3, 1], [1, 0.4, 0], 1, 0.05)), op(2, 0.4, env([0.001, 0.2], [1, 0.2], 1, 0.05)),
  op(5, 0.2, env([0.001, 0.1], [1, 0], 1, 0.05)), op(1, 0.2, env([0.001, 0.1], [1, 0], 1, 0.05)),
]));

// ---------- analogue ----------
const A = (o: Partial<Omit<AnaPatch, 'kind' | 'name'>>): Omit<AnaPatch, 'kind' | 'name'> => ({
  saw: 0, pulse: 0, pwm: 0.5, sub: 0, noise: 0, cutoff: 2000, reso: 0.1, envAmt: 2, keyTrack: 0.5, hpf: 0,
  fenv: env([0.005, 0.4], [1, 0.3], 1, 0.3), aenv: env([0.005, 0.2], [1, 0.9], 1, 0.3), gain: 0.8, ...o,
});
put(ana('Poly Brass', A({ saw: 1, detune2: 8, cutoff: 700, reso: 0.15, envAmt: 2.6, fenv: env([0.06, 0.5], [1, 0.45], 1, 0.25), aenv: env([0.03, 0.2], [1, 0.95], 1, 0.22) })));
put(ana('Brass Stab', A({ saw: 1, detune2: 10, cutoff: 600, reso: 0.2, envAmt: 3.2, fenv: env([0.005, 0.18], [1, 0.1], 1, 0.12), aenv: env([0.003, 0.15], [1, 0.6], 1, 0.12) })));
put(ana('String Machine', A({ saw: 0.8, pulse: 0.3, pwm: 0.7, detune2: 5, cutoff: 3200, reso: 0, envAmt: 0.3, hpf: 180, fenv: env([0.4, 1], [1, 0.8], 1, 0.8), aenv: env([0.35, 0.5], [1, 0.9], 1, 0.9), gain: 0.6 })));
put(ana('Juno Pad', A({ pulse: 0.8, pwm: 0.68, sub: 0.3, saw: 0.3, cutoff: 1400, reso: 0.25, envAmt: 1.2, fenv: env([0.8, 1.5], [1, 0.5], 1, 1.2), aenv: env([0.5, 0.5], [1, 0.95], 1, 1.3), gain: 0.6, lfoHz: 5, lfoPitch: 3, lfoDelay: 0.5 })));
put(ana('Sub Bass', A({ pulse: 0.6, pwm: 0.5, sub: 0.8, cutoff: 280, reso: 0.25, envAmt: 2, keyTrack: 0.3, fenv: env([0.003, 0.25], [1, 0.15], 1, 0.08), aenv: env([0.003, 0.3], [1, 0.85], 1, 0.06), gain: 1.0 })));
put(ana('Saw Bass', A({ saw: 1, sub: 0.4, cutoff: 350, reso: 0.45, envAmt: 2.8, keyTrack: 0.3, fenv: env([0.002, 0.18], [1, 0.05], 1, 0.06), aenv: env([0.002, 0.2], [1, 0.8], 1, 0.05), gain: 0.95 })));
put(ana('Mono Lead', A({ saw: 1, detune2: 4, cutoff: 1500, reso: 0.3, envAmt: 1.5, fenv: env([0.01, 0.4], [1, 0.6], 1, 0.2), aenv: env([0.01, 0.2], [1, 0.9], 1, 0.2), lfoHz: 5.5, lfoPitch: 12, lfoDelay: 0.35, gain: 0.7 })));
put(ana('Sync Sweep', A({ saw: 1, cutoff: 200, reso: 0.6, envAmt: 6, fenv: env([1.2, 0.3], [1, 0.2], 1, 0.3), aenv: env([0.01, 1], [1, 1], 1, 0.3), gain: 0.6 })));
put(ana('Noise Riser', A({ noise: 1, cutoff: 300, reso: 0.5, envAmt: 5, keyTrack: 0, fenv: env([2, 0.1], [1, 1], 1, 0.3, 'lin'), aenv: env([1.8, 0.1], [1, 1], 1, 0.4, 'lin'), gain: 0.5 })));
put(ana('Sweep Down', A({ noise: 1, cutoff: 9000, reso: 0.4, envAmt: -5, keyTrack: 0, fenv: env([1.5, 0.1], [1, 1], 1, 0.3, 'lin'), aenv: env([0.01, 1.4], [1, 0.0], 1, 0.2), gain: 0.5 })));
put(ana('Zap', A({ pulse: 1, pwm: 0.5, cutoff: 6000, reso: 0.7, envAmt: -4, keyTrack: 0, fenv: env([0.001, 0.2], [1, 1], 1, 0.05), aenv: env([0.001, 0.25], [1, 0], 1, 0.05), gain: 0.5 })));
put(ana('Pluck', A({ saw: 0.7, pulse: 0.4, pwm: 0.6, cutoff: 500, reso: 0.3, envAmt: 3.5, fenv: env([0.001, 0.15], [1, 0], 1, 0.1), aenv: env([0.001, 0.5], [1, 0], 1, 0.2), gain: 0.8 })));

// ---------- additive ----------
put(add('Drawbar Organ', { partials: [[0.5, 0.6], [1, 1], [1.5, 0.4], [2, 0.6], [3, 0.3], [4, 0.25], [6, 0.12], [8, 0.1]], env: env([0.005, 0.1], [1, 1], 1, 0.06, 'lin'), vibHz: 6.7, vibCents: 6, gain: 0.25 }));
// a sung 'aah' made from partials shaped by two vowel formants (about 700 and 1200 Hz); a pad, not a singer
put(add('Choir Aah', { partials: Array.from({ length: 24 }, (_, k) => [k + 1, 0.6 / (k + 1) + 0.5 * Math.exp(-((((k + 1) * 220 - 700) / 180) ** 2)) + 0.3 * Math.exp(-((((k + 1) * 220 - 1200) / 220) ** 2))] as [number, number]),
  env: env([0.45, 0.5], [1, 0.9], 1, 0.9), vibHz: 5.2, vibCents: 9, gain: 0.12 }));
put(add('Tin Whistle', { partials: [[1, 1], [2, 0.18], [3, 0.08], [4, 0.03]], env: env([0.03, 0.2], [1, 0.85], 1, 0.08), vibHz: 5.5, vibCents: 14, gain: 0.35 }));
put(add('Piano', { partials: Array.from({ length: 14 }, (_, k) => [k + 1, Math.pow(0.62, k)] as [number, number]), inharm: 0.0004, env: env([0.002, 0.25, 3.5], [1, 0.45, 0], 1, 0.25), gain: 0.35 }));
put(add('Sine Pip', { partials: [[1, 1]], env: env([0.002, 0.1], [1, 1], 1, 0.005, 'lin'), gain: 0.5 }));

export const PATCH_NAMES = Object.keys(PATCHES);
