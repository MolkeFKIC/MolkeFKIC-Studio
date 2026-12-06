// TV Chain M3: the tube camera's memory. Lag (a picture fades out over a few fields and builds up a little slowly)
// and comet tails (very bright highlights leave a trail as they move). These need every field before, in order, so
// video and capture exports run them here, field by field, before frames go to the engine's workers. A still
// picture is a steady state, where lag changes nothing.
import { SpecTable } from './spec';
import { ChainSettings } from './settings';
import { LinearImage } from './exr';
import { lighting, cometThreshold } from './front';

export interface LagParams { A: number; r: number; rUp: number }

/** Lag per colour (R, G, B). Unbiased: the data sheet's two-stage fit per channel. With bias light: neutral, the same
 *  in R, G and B, green's decay scaled so the residual after 60 ms is the set value; build-up lag scaled the same
 *  way [DERIVED]. */
export function lagParams(s: SpecTable, set: ChainSettings): LagParams[] {
  const id = 'C.tube_decay_lag_no_bias_light_low_key_xq1020', up = 'C.tube_build_up_lag_same_conditions';
  if (set.C.lag === 'off') return [0, 1, 2].map(() => ({ A: 0, r: 0, rUp: 0 }));
  if (set.C.lag === 'unbiased') return (['R', 'G', 'B'] as const).map((k) => ({ A: s.v(id, `${k}_A`), r: s.v(id, `${k}_r`), rUp: s.v(up, `${k}_r_up`) }));
  const r = s.v(id, 'G_r'), scale = set.C.lag60 / s.v(id, 'G_60ms');
  const A = (set.C.lag60 / 100) / r ** 3;
  const miss = (1 - s.v(up, 'G_60ms') / 100) * scale;
  return [0, 1, 2].map(() => ({ A, r, rUp: Math.cbrt(miss) }));
}

/** Comet trail: how much of a highlight's excess over the threshold is kept each field [stand-in]. */
export const COMET_KEEP = 0.8;

export class TubeMemory {
  private lag: LagParams[];
  private T: number[];
  private st: { s: Float32Array; prev: Float32Array; c: Float32Array }[] | null = null;
  private w = 0; private h = 0;

  static wanted(set: ChainSettings) { return set.origin === 'camera' && set.on.C && set.C.pickup === 'tube'; }

  constructor(s: SpecTable, set: ChainSettings) {
    this.lag = lagParams(s, set);
    // the threshold is in light on the tube; this runs on scene light, so divide by stage A's gain and the trim
    const g = lighting(s, set).gain, trim = Math.pow(2, set.exposureEV), T = cometThreshold(s, set);
    this.T = g.map((x) => T / Math.max(1e-6, x * trim));
  }

  /** The next field (scene light) -> what the tube gives out for it. */
  field(img: LinearImage): LinearImage {
    const n = img.width * img.height;
    const first = !this.st || this.w !== img.width || this.h !== img.height;
    if (first) { this.st = [0, 1, 2].map(() => ({ s: new Float32Array(n), prev: new Float32Array(n), c: new Float32Array(n) })); this.w = img.width; this.h = img.height; }
    const out: LinearImage = { ...img, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n) };
    [img.r, img.g, img.b].forEach((x, k) => {
      const { A, r, rUp } = this.lag[k], T = this.T[k], st = this.st![k], y = [out.r, out.g, out.b][k];
      const { s, prev, c } = st;
      for (let i = 0; i < n; i++) {
        const v = x[i], e = v > T ? v - T : 0;
        if (first) { s[i] = A * v; prev[i] = v; c[i] = e; y[i] = v; continue; }
        // decay: y = (1 - A) x + s, s <- r s + A (1 - r) x; build-up: one pole, r_up per field
        let o = (1 - A) * v + s[i];
        s[i] = r * s[i] + A * (1 - r) * v;
        if (v > prev[i]) o = rUp * prev[i] + (1 - rUp) * v;
        prev[i] = o;
        const cn = Math.max(e, COMET_KEEP * c[i]); c[i] = cn;
        y[i] = o + (cn - e);
      }
    });
    return out;
  }
}
