import { GenSpec } from './types';
import { fbm2, grid, smooth, whole } from './util';
import { P } from '../filters';

/** Lines: stripes at a whole-number slope, so they run off one edge and in at the other. */
export const LINES: GenSpec = {
  id: 'lines', name: 'Lines', help: 'Stripes. Across and Down count how many times the stripe repeats in each direction: 8 and 0 is vertical bars, 0 and 8 is horizontal, 8 and 8 is diagonal.',
  params: [P('nx', 'Across', 0, 64, 1, 8), P('ny', 'Down', 0, 64, 1, 0), P('width', 'Line width', 0.02, 0.98, 0.01, 0.4), P('soft', 'Soft edge', 0, 1, 0.01, 0.05), P('wobble', 'Wobble', 0, 1, 0.01, 0, 'Bends the lines with noise.')],
  run: (w, h, p, seed) => {
    const nx = whole(p.nx, 0), ny = whole(p.ny, 0), half = p.width / 2, soft = Math.max(p.soft / 2, 1e-4);
    return grid(w, h, (u, v) => {
      const bend = p.wobble ? (fbm2(u, v, 4, 4, 3, seed) - 0.5) * p.wobble * 0.5 : 0;
      const t = (nx * u + ny * v) + bend, d = Math.abs(t - Math.floor(t) - 0.5);
      return 1 - smooth(half - soft, half + soft, d);
    });
  },
};
