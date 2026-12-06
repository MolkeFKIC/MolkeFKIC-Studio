import { GenSpec } from './types';
import { fbm2, grid, clamp01, whole } from './util';
import { worley } from '../noise';
import { P } from '../filters';

/** Noise: clouds, ridges or cells. All tile. */
export const NOISE: GenSpec = {
  id: 'noise', name: 'Noise', help: 'Clouds (0), ridges like cracked ground (1) or round cells (2). Size is how many blobs fit across.',
  params: [P('kind', 'Kind (0 clouds, 1 ridges, 2 cells)', 0, 2, 1, 0), P('size', 'Size', 1, 64, 1, 6), P('detail', 'Detail (octaves)', 1, 8, 1, 5), P('gain', 'Fine detail strength', 0.1, 0.9, 0.01, 0.5), P('contrast', 'Contrast', 0, 2, 0.01, 1)],
  run: (w, h, p, seed) => {
    const n = whole(p.size), kind = Math.round(p.kind), oct = whole(p.detail);
    return grid(w, h, (u, v) => {
      let t: number;
      if (kind === 2) t = clamp01(worley(u, v, n, seed)[0] * 1.2);
      else if (kind === 1) t = 1 - Math.abs(fbm2(u, v, n, n, oct, seed, p.gain) - 0.5) * 2;
      else t = fbm2(u, v, n, n, oct, seed, p.gain);
      return clamp01((t - 0.5) * p.contrast + 0.5);
    });
  },
};
