import { GenSpec } from './types';
import { fbm2, grid, smooth, whole } from './util';
import { P } from '../filters';

/** Dirt: blotches with grain, optionally stretched into streaks. 1 is dirty. */
export const DIRT: GenSpec = {
  id: 'dirt', name: 'Dirt', help: 'Grime, damp and stains. White is dirty. Streaks stretches the stains downwards, like rain runs.',
  params: [P('size', 'Blotch size', 1, 32, 1, 5), P('amount', 'How much', 0, 1, 0.01, 0.45), P('streaks', 'Streaks', 0, 1, 0.01, 0.2), P('grain', 'Grain', 0, 1, 0.01, 0.5), P('edge', 'Hard edge', 0.02, 1, 0.01, 0.35, 'Small is crisp blotches, large is a soft haze.')],
  run: (w, h, p, seed) => {
    const cx = whole(p.size), cy = Math.max(1, Math.round(cx * (1 - p.streaks * 0.85))), fine = whole(Math.max(cx * 6, 24));
    return grid(w, h, (u, v) => {
      const blot = fbm2(u, v, cx, cy, 5, seed), g = p.grain ? fbm2(u, v, fine, fine, 2, seed + 91) : 0.5;
      const t = blot + (g - 0.5) * p.grain * 0.5, lo = 1 - p.amount;
      return smooth(lo - p.edge * 0.5, lo + p.edge * 0.5, t);
    });
  },
};
