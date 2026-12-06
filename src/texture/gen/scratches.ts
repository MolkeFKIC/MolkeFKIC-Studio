import { GenSpec } from './types';
import { mod } from './util';
import { rng } from '../noise';
import { P } from '../filters';

/** Scratches: thin random lines that wrap round the edges. 1 on a scratch, 0 elsewhere. */
export const SCRATCHES: GenSpec = {
  id: 'scratches', name: 'Scratches', help: 'Thin scratches in one general direction. White is a scratch.',
  params: [P('count', 'How many', 1, 600, 1, 80), P('length', 'Length (% of width)', 1, 100, 1, 20), P('angle', 'Direction (degrees)', 0, 180, 1, 20), P('spread', 'Direction spread', 0, 180, 1, 25),
    P('width', 'Thickness (pixels)', 1, 6, 1, 1), P('wander', 'Wobble', 0, 1, 0.01, 0.15), P('fade', 'Strength spread', 0, 1, 0.01, 0.5)],
  run: (w, h, p, seed) => {
    const o = new Float32Array(w * h), R = rng(seed), rad = Math.PI / 180, r = Math.max(0, (p.width - 1) / 2);
    for (let i = 0; i < p.count; i++) {
      let x = R() * w, y = R() * h;
      const a = (p.angle + (R() - 0.5) * p.spread) * rad, len = p.length / 100 * w * (0.4 + R() * 0.6), br = 1 - p.fade * R() * 0.7;
      let ang = a;
      for (let t = 0; t < len; t++) {
        const fall = Math.min(1, t / 6, (len - t) / 6) * br;
        for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
          if (dx * dx + dy * dy > r * r + 0.25) continue;
          const k = mod(Math.floor(y) + dy, h) * w + mod(Math.floor(x) + dx, w);
          if (fall > o[k]) o[k] = fall;
        }
        ang += (R() - 0.5) * p.wander * 0.3; x += Math.cos(ang); y += Math.sin(ang);
      }
    }
    return o;
  },
};
