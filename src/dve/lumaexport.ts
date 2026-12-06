// DVE one-picture wipes (3 Dec 2026, stage 4): any wipe as ONE grey picture, where each point's brightness is the
// moment it switches to the new picture (black = at the start, white = at the end). Unity (the game's
// "UI Luma Wipe" shader), Premiere's Gradient Wipe, Resolve, Shotcut, Kdenlive and OBS all play these.
// A fixed wipe is worked out exactly; one whose positioner moves is found by stepping through the wipe.
// The soft edge and border are left out: the player sets its own softness.
import type { WipeSettings } from './types';
import { pattern } from './wipes';
import { wipeAt } from './engine';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Switch times, 0..1, for an outW x outH picture. `wide` = a 16:9 picture with the 4:3 pattern carried on
 *  out to the sides (circles stay round; parts the pattern never reaches switch at the very end). */
export function switchTimes(w0: WipeSettings, outW: number, outH: number, wide = false): Float32Array {
  const w: WipeSettings = { ...w0, soft: 0, border: 0 };
  const out = new Float32Array(outW * outH);
  const sx = wide ? (16 / 9) / (4 / 3) : 1;
  const m = Math.abs(w.wave) + 1e-4;
  const xAt = (x: number) => 0.5 + (((x + 0.5) / outW) - 0.5) * sx;
  if (!w.path?.length) {
    const g = pattern(w);
    for (let y = 0; y < outH; y++) { const yy = (y + 0.5) / outH; for (let x = 0; x < outW; x++) out[y * outW + x] = clamp01((g(xAt(x), yy) + m) / (1 + 2 * m)); }
    return out;
  }
  // a moving positioner: step through the wipe and note when each point first goes over to B
  const N = 96;
  out.fill(1);
  const done = new Uint8Array(outW * outH);
  let prev: Float32Array | null = null;
  for (let s = 0; s <= N; s++) {
    const t = s / N, wt = wipeAt(w, t), g = pattern(wt), L = -m + t * (1 + 2 * m);
    const d = new Float32Array(outW * outH);
    for (let y = 0; y < outH; y++) { const yy = (y + 0.5) / outH; for (let x = 0; x < outW; x++) {
      const i = y * outW + x; d[i] = g(xAt(x), yy) - L;
      if (!done[i] && d[i] < 0) {
        done[i] = 1;
        // between the last step and this one, where did it cross? (a straight line between the two)
        const p = prev ? prev[i] : d[i];
        out[i] = s === 0 || p <= 0 ? t : clamp01(t - (1 / N) * (-d[i] / (p - d[i])));
      }
    } }
    prev = d;
  }
  return out;
}

/** 8-bit RGBA (grey, opaque) for a PNG. */
export function lumaRgba(times: Float32Array, w: number, h: number): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const v = Math.round(times[i] * 255); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  return d;
}
