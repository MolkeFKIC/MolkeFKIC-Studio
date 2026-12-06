// TEXTURE tools: the anchor point. Scale and turn happen round it, so a stamp or a projected material grows from the
// spot you chose and not from the corner of the sheet.
export interface Anchor { x: number; y: number }
export interface Xform { dx: number; dy: number; scale: number; turn: number }   // move (px), scale (1 = same size), turn (degrees)
export const XFORM_NONE: Xform = { dx: 0, dy: 0, scale: 1, turn: 0 };

/** Where a point of the source lands: scale and turn round the anchor, then move. */
export function forward(a: Anchor, t: Xform, x: number, y: number): [number, number] {
  const r = t.turn * Math.PI / 180, c = Math.cos(r) * t.scale, s = Math.sin(r) * t.scale, ux = x - a.x, uy = y - a.y;
  return [a.x + t.dx + ux * c - uy * s, a.y + t.dy + ux * s + uy * c];
}
/** The source point that lands on (x, y). Undoes `forward`. */
export function backward(a: Anchor, t: Xform, x: number, y: number): [number, number] {
  const r = -t.turn * Math.PI / 180, k = 1 / (t.scale || 1e-6), c = Math.cos(r) * k, s = Math.sin(r) * k, ux = x - a.x - t.dx, uy = y - a.y - t.dy;
  return [a.x + ux * c - uy * s, a.y + ux * s + uy * c];
}
/** Move the anchor without moving the picture: the move absorbs the difference. */
export function moveAnchor(a: Anchor, t: Xform, to: Anchor): Xform {
  const [fx, fy] = forward(a, { ...t, dx: 0, dy: 0 }, to.x, to.y);
  return { ...t, dx: t.dx + fx - to.x, dy: t.dy + fy - to.y };
}
