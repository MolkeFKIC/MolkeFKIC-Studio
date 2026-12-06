// TEXTURE tab: a pixel grid over the UV sheet, and straight lines. The grid cell is a whole number of texture pixels
// (1 to 256). Snap puts a point on the middle of the cell it lands in.
export const GRID_SIZES = [1, 2, 4, 8, 16, 32, 64, 128, 256];

/** The middle of the cell that holds (x, y). */
export const snapToCell = (x: number, y: number, cell: number): { x: number; y: number } => ({ x: (Math.floor(x / cell) + 0.5) * cell, y: (Math.floor(y / cell) + 0.5) * cell });

/** Where a Shift line runs: from the last point to the new one, both on cell middles when snapping is on. */
export function lineEnds(from: { x: number; y: number } | null, to: { x: number; y: number }, snap: boolean, cell: number): { a: { x: number; y: number }; b: { x: number; y: number } } {
  const s = (p: { x: number; y: number }) => snap ? snapToCell(p.x, p.y, cell) : p;
  return { a: s(from ?? to), b: s(to) };
}

/** Grid lines for a sheet of w x h pixels, in screen pixels. Cells under 4 screen pixels wide are left out (they only make grey mush). */
export function gridLines(w: number, h: number, cell: number, G: { sc: number; x0: number; y0: number }, viewW: number, viewH: number): [number, number, number, number][] {
  if (cell * G.sc < 4) return [];
  const out: [number, number, number, number][] = [], X1 = G.x0 + w * G.sc, Y1 = G.y0 + h * G.sc;
  for (let x = 0; x <= w; x += cell) { const sx = Math.round(G.x0 + x * G.sc) + 0.5; if (sx >= 0 && sx <= viewW) out.push([sx, Math.max(0, G.y0), sx, Math.min(viewH, Y1)]); }
  for (let y = 0; y <= h; y += cell) { const sy = Math.round(G.y0 + y * G.sc) + 0.5; if (sy >= 0 && sy <= viewH) out.push([Math.max(0, G.x0), sy, Math.min(viewW, X1), sy]); }
  return out;
}
