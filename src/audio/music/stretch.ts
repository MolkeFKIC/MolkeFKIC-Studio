// EDITOR: changing speed, pitch and length.
//  - varispeed: speed and pitch together, like a tape machine or a turntable (always clean)
//  - stretch: length without pitch (WSOLA: overlapping grains lined up by similarity), like a period
//    time-compressor / Eventide-style box; with `pitch` it also shifts pitch at the same length
import { resample } from '../dsp';
import { SR } from './synth';

/** Play `factor` times faster (2 = an octave up, half the length). Resampled with a windowed sinc. */
export function varispeed(x: Float64Array, factor: number): Float64Array {
  if (Math.abs(factor - 1) < 1e-9) return x.slice();
  // resample from SR*factor to SR with a rational approximation (0.1 % steps)
  const num = Math.round(factor * 1000), den = 1000;
  return resample(x, SR * num / 50, SR * den / 50, 0.45 * SR * Math.min(1, den / num), 16);
}

/** Change length by `ratio` (2 = twice as long) keeping pitch. WSOLA with 40 ms grains. */
export function stretch(x: Float64Array, ratio: number): Float64Array {
  if (Math.abs(ratio - 1) < 1e-6) return x.slice();
  const W = Math.round(0.04 * SR), H = W >> 1, tol = Math.round(0.012 * SR);
  const outLen = Math.round(x.length * ratio), out = new Float64Array(outLen + W), norm = new Float64Array(outLen + W);
  const win = new Float64Array(W); for (let i = 0; i < W; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / W);
  let prevIn = 0;
  for (let o = 0; o < outLen; o += H) {
    const ideal = Math.round(o / ratio);
    // best match: the input grain whose start looks most like where the last grain would naturally have continued
    let best = ideal, bestScore = -Infinity;
    if (o > 0) {
      const nat = prevIn + H;
      for (let d = -tol; d <= tol; d += 2) {
        const c = ideal + d; if (c < 0 || c + W > x.length) continue;
        let s = 0; for (let i = 0; i < W; i += 4) s += x[c + i] * x[nat + i < x.length ? nat + i : x.length - 1];
        if (s > bestScore) { bestScore = s; best = c; }
      }
    }
    best = Math.max(0, Math.min(x.length - 1, best));
    for (let i = 0; i < W && best + i < x.length; i++) { out[o + i] += x[best + i] * win[i]; norm[o + i] += win[i]; }
    prevIn = best;
  }
  for (let i = 0; i < outLen; i++) out[i] = norm[i] > 1e-3 ? out[i] / norm[i] : 0;
  return out.slice(0, outLen);
}

/** Shift pitch by `semis` keeping the length: stretch, then varispeed back. */
export function pitchShift(x: Float64Array, semis: number): Float64Array {
  if (Math.abs(semis) < 1e-6) return x.slice();
  const f = Math.pow(2, semis / 12);
  const y = varispeed(stretch(x, f), f);
  const out = new Float64Array(x.length); out.set(y.subarray(0, Math.min(y.length, x.length)));
  return out;
}
