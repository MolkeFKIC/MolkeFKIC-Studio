import { GenSpec } from './types';
import { fbm2, grid, smooth, whole } from './util';
import { worley } from '../noise';
import { P } from '../filters';

/** Edge wear: the borders of random cells chip away, as on a worn stone or painted plate. 1 is worn bare. */
export const EDGEWEAR: GenSpec = {
  id: 'edgewear', name: 'Edge wear', help: 'Worn borders around random patches, with chips and flecks. White is worn bare. For wear that follows your model\'s own edges, use the baked maps from the Baking box.',
  params: [P('cells', 'Patches', 1, 32, 1, 5), P('width', 'Wear width', 0.01, 0.5, 0.01, 0.12), P('amount', 'How much', 0, 1, 0.01, 0.6), P('chips', 'Chip size', 1, 64, 1, 24), P('rough', 'Ragged edge', 0, 1, 0.01, 0.6)],
  run: (w, h, p, seed) => {
    const n = whole(p.cells), c = whole(p.chips);
    return grid(w, h, (u, v) => {
      const [f1, f2] = worley(u, v, n, seed), e = (f2 - f1) / 2;                 // 0 on the border between two patches
      const near = 1 - smooth(0, p.width, e);
      const chip = fbm2(u, v, c, c, 4, seed + 31), cut = 1 - p.amount;
      return near * smooth(cut - p.rough * 0.5, cut + 0.05 + (1 - p.rough) * 0.05, chip + (near - 0.5) * 0.35);
    });
  },
};
