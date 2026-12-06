import { GenSpec } from './types';
import { cellRnd, clamp01, grid, mod, whole } from './util';
import { P } from '../filters';

/** Bricks: 0 in the mortar, up to 1 on the brick face, each brick a little lighter or darker. */
export const BRICKS: GenSpec = {
  id: 'bricks', name: 'Bricks', help: 'Rows of bricks with mortar between them. Black is mortar, white the brick face.',
  params: [P('cols', 'Bricks across', 1, 32, 1, 6), P('rows', 'Rows', 2, 64, 2, 12, 'Kept even so the pattern tiles.'), P('mortar', 'Mortar width', 0, 0.6, 0.01, 0.14, 'As a share of the brick height.'),
    P('offset', 'Row shift', 0, 1, 0.05, 0.5, '0.5 is the usual running bond.'), P('bevel', 'Rounded edge', 0, 1, 0.05, 0.3), P('vary', 'Brick to brick variation', 0, 1, 0.01, 0.3)],
  run: (w, h, p, seed) => {
    const cols = whole(p.cols), rows = whole(p.rows, 2, 2), bw = w / cols, bh = h / rows, m = p.mortar * bh * 0.5, bev = Math.max(p.bevel * bh * 0.5, 1e-3);
    return grid(w, h, (u, v) => {
      const r = Math.floor(v * rows), cu = u * cols + mod(r, 2) * p.offset, c = Math.floor(cu);
      const fx = cu - c, fy = v * rows - r, d = Math.min(Math.min(fx, 1 - fx) * bw, Math.min(fy, 1 - fy) * bh);
      if (d < m) return 0;
      return clamp01((d - m) / bev) * (1 - p.vary * 0.5 * cellRnd(c, r, cols, rows, seed));
    });
  },
};
