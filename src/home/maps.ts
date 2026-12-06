// HOME COMPUTER tab: tile map helpers. Auto edges: a set of 16 tiles in a fixed order (tile = first + edges, where the
// edges are N 1, E 2, S 4, W 8 for each side that touches the same ground). Paint the ground and the right edge
// pieces are chosen for you and for its neighbours, the usual "4-bit" auto-tile rule of tile editors.
export const AUTO_N = 1, AUTO_E = 2, AUTO_S = 4, AUTO_W = 8;

/** Put (or with erase, take away) ground at (i, j) and fix the edge pieces round it. `tiles` is changed in place. */
export function autoPaint(tiles: number[], w: number, h: number, i: number, j: number, first: number, erase: boolean) {
  const inSet = (t: number) => t >= first && t < first + 16;
  if (i < 0 || j < 0 || i >= w || j >= h) return;
  tiles[j * w + i] = erase ? -1 : first;
  for (const [di, dj] of [[0, 0], [0, -1], [1, 0], [0, 1], [-1, 0]]) {
    const x = i + di, y = j + dj;
    if (x < 0 || y < 0 || x >= w || y >= h || !inSet(tiles[y * w + x])) continue;
    const at = (a: number, b: number) => a >= 0 && b >= 0 && a < w && b < h && inSet(tiles[b * w + a]);
    tiles[y * w + x] = first + (at(x, y - 1) ? AUTO_N : 0) + (at(x + 1, y) ? AUTO_E : 0) + (at(x, y + 1) ? AUTO_S : 0) + (at(x - 1, y) ? AUTO_W : 0);
  }
}
/** What each of the 16 tiles in an edge set is for, in words (for the tile strip's help). */
export const autoLabel = (k: number) => k === 15 ? 'middle (ground on every side)' : k === 0 ? 'on its own' :
  'ground to the ' + ['N', 'E', 'S', 'W'].filter((_, b) => k & (1 << b)).join(', ');
