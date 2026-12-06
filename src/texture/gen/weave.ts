import { GenSpec } from './types';
import { fbm2, grid, mod, whole } from './util';
import { P } from '../filters';

/** Fabric weave: threads over and under. Black is the gap between threads, white the top of a thread. */
export const WEAVE: GenSpec = {
  id: 'weave', name: 'Fabric weave', help: 'Woven cloth. Plain goes over one, under one. Twill goes over two, under two, and shows diagonal ribs. Fuzz adds loose fibres.',
  params: [P('threads', 'Threads across', 4, 128, 4, 24, 'Kept to a multiple of four so both weaves tile.'), P('twill', 'Twill (1 = yes)', 0, 1, 1, 0), P('gap', 'Gap between threads', 0, 0.5, 0.01, 0.08), P('round', 'Thread roundness', 0, 1, 0.01, 0.7), P('fuzz', 'Fuzz', 0, 1, 0.01, 0.2)],
  run: (w, h, p, seed) => {
    const n = whole(p.threads, 4, 4), twill = p.twill >= 0.5;
    return grid(w, h, (u, v) => {
      const a = u * n, b = v * n, i = Math.floor(a), j = Math.floor(b), fx = a - i, fy = b - j;
      const horizOver = twill ? mod(i - j, 4) < 2 : (i + j) % 2 === 0;
      const along = horizOver ? fx : fy, across = horizOver ? fy : fx;
      const g = p.gap * 0.5, ac = Math.abs(across - 0.5) * 2;                       // 0 in the middle of the thread, 1 at its edge
      if (ac > 1 - g * 2) return 0;
      const body = 1 - p.round * ac * ac * 0.9, dip = 1 - 0.35 * Math.pow(Math.abs(along - 0.5) * 2, 3);   // thread dips where it goes under
      const f = p.fuzz ? 1 - p.fuzz * 0.4 * fbm2(u, v, n * 2, n * 2, 2, seed) : 1;
      return Math.max(0, Math.min(1, body * dip * f));
    });
  },
};
