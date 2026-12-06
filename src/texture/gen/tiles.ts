import { GenSpec } from './types';
import { cellRnd, clamp01, grid, mod, whole } from './util';
import { P } from '../filters';

/** One random per diamond. Wrapping in u moves (i, j) by (cols, rows) and wrapping in v by (cols, -rows); fold both into one cell. */
function diaRnd(i: number, j: number, cols: number, rows: number, seed: number) {
  let a = mod(i, 2 * cols), b = mod(j, 2 * rows);
  if (a >= cols) { a -= cols; b = mod(b + rows, 2 * rows); }
  return cellRnd(a, b, cols, 2 * rows, seed);
}
/** Floor tiles on a square grid, or turned 45 degrees. 0 in the grout, up to 1 on the tile. */
export const TILES: GenSpec = {
  id: 'tiles', name: 'Tiles', help: 'Square tiles with grout. Black is grout, white the tile face. Diamond turns the grid 45 degrees.',
  params: [P('cols', 'Tiles across', 1, 32, 1, 6), P('rows', 'Tiles down', 1, 32, 1, 6), P('grout', 'Grout width', 0, 0.6, 0.01, 0.1), P('bevel', 'Rounded edge', 0, 1, 0.05, 0.25), P('vary', 'Tile to tile variation', 0, 1, 0.01, 0.35), P('diamond', 'Diamond (1 = yes)', 0, 1, 1, 0)],
  run: (w, h, p, seed) => {
    const cols = whole(p.cols), rows = whole(p.rows), dia = p.diamond >= 0.5, bw = w / cols, bh = h / rows, g = p.grout * Math.min(bw, bh) * 0.5, bev = Math.max(p.bevel * Math.min(bw, bh) * 0.5, 1e-3);
    return grid(w, h, (u, v) => {
      // Diamond: rotate 45 degrees. (u + v) and (u - v) both gain a whole number of cells when u or v wraps.
      const a = dia ? (u + v) * cols : u * cols, b = dia ? (u - v) * rows : v * rows;
      const i = Math.floor(a), j = Math.floor(b), fx = a - i, fy = b - j;
      const d = Math.min(Math.min(fx, 1 - fx) * bw, Math.min(fy, 1 - fy) * bh) * (dia ? 0.7071 * 2 : 1);
      if (d < g) return 0;
      return clamp01((d - g) / bev) * (1 - p.vary * 0.5 * (dia ? diaRnd(i, j, cols, rows, seed) : cellRnd(i, j, cols, rows, seed)));
    });
  },
};
