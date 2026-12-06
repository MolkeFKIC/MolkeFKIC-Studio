// Shared transform handles (MolkeFKIC, 3 Dec 2026: "one set of tools" for PAINT, EDIT and CAPTION).
// A shape is a picture's 16 control points (4 x 4, row by row) in the tab's own pixel units, a warp flag and a crop.
// Not warped: the points follow the perspective of the 4 corners. Warped: a bicubic Bezier patch through all 16.
// The maths only: no drawing, no picture data, so any tab can use it. `aspect` is the pixel shape (PAINT's stored
// pixels are 768/720 wide; 1 for square pixels), used so turning and sizing look right on screen.

export type Pt = { x: number; y: number };
export type Crop = { l: number; t: number; r: number; b: number };
export interface Shape { pts: Pt[]; warped: boolean; crop: Crop }
export type Tool = 'move' | 'rotate' | 'skew' | 'persp' | 'warp' | 'crop';
export type DragKind = 'move' | 'corner' | 'edge' | 'rot' | 'skew' | 'persp' | 'warp' | 'crop';
export interface Handle { kind: DragKind; i: number; at: Pt }
export interface Drag { kind: DragKind; i: number; start: Pt; pts0: Pt[]; crop0: Crop }

/** The 4 corners, clockwise from top left. */
export const corners = (S: Shape): Pt[] => [S.pts[0], S.pts[3], S.pts[15], S.pts[12]];
export const centre = (S: Shape): Pt => { const c = corners(S); return { x: (c[0].x + c[1].x + c[2].x + c[3].x) / 4, y: (c[0].y + c[1].y + c[2].y + c[3].y) / 4 }; };
const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Homography taking the unit square to the quad c (TL, TR, BR, BL). */
function homography(c: Pt[]) {
  const [p0, p1, p2, p3] = c;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0, h = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    g = (dx3 * dy2 - dx2 * dy3) / den; h = (dx1 * dy3 - dx3 * dy1) / den;
  }
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + h * p3.x, cc = p0.x;
  const d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + h * p3.y, f = p0.y;
  return (u: number, v: number): Pt => { const w = g * u + h * v + 1; return { x: (a * u + b * v + cc) / w, y: (d * u + e * v + f) / w }; };
}
/** Put the shape on these 4 corners (flat, perspective allowed), forgetting any warp. */
export function setCorners(S: Shape, c: Pt[]) {
  const H = homography(c);
  S.pts = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) S.pts.push(H(i / 3, j / 3));
  S.warped = false;
}
const bern = (t: number) => { const s = 1 - t; return [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]; };
/** Where the picture point (u, v) (0..1 across the whole, uncropped picture) lands. */
export function mapper(S: Shape): (u: number, v: number) => Pt {
  if (!S.warped) return homography(corners(S));
  const P = S.pts;
  return (u, v) => {
    const bu = bern(u), bv = bern(v); let x = 0, y = 0;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const w = bu[i] * bv[j]; x += P[j * 4 + i].x * w; y += P[j * 4 + i].y * w; }
    return { x, y };
  };
}
/** The picture point under a point (nearest on a grid, then a few Newton steps). */
export function unmap(S: Shape, p: Pt): { u: number; v: number } {
  const M = mapper(S);
  let bu = 0.5, bv = 0.5, bd = Infinity;
  const N = 24;
  for (let j = -2; j <= N + 2; j++) for (let i = -2; i <= N + 2; i++) {
    const q = M(i / N, j / N), d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    if (d < bd) { bd = d; bu = i / N; bv = j / N; }
  }
  for (let it = 0; it < 6; it++) {
    const q = M(bu, bv), e = 1e-3, qu = M(bu + e, bv), qv = M(bu, bv + e);
    const a = (qu.x - q.x) / e, b = (qv.x - q.x) / e, c = (qu.y - q.y) / e, d = (qv.y - q.y) / e;
    const det = a * d - b * c; if (Math.abs(det) < 1e-9) break;
    const rx = p.x - q.x, ry = p.y - q.y;
    bu += (d * rx - b * ry) / det; bv += (-c * rx + a * ry) / det;
  }
  return { u: bu, v: bv };
}
/** Is the point on the visible (cropped) part of the shape? */
export function inside(S: Shape, p: Pt) {
  const { u, v } = unmap(S, p), cr = S.crop;
  return u >= cr.l && u <= cr.r && v >= cr.t && v <= cr.b;
}
/** The handles a tool shows. rotOff: how far the round turn handle sits above the top edge (in square units). */
export function handles(S: Shape, tool: Tool, aspect = 1, rotOff = 20): Handle[] {
  const c = corners(S), e = [mid(c[0], c[1]), mid(c[1], c[2]), mid(c[2], c[3]), mid(c[3], c[0])];
  const rot = (): Pt => {
    const top = mid(c[0], c[1]), cen = centre(S), dx = (top.x - cen.x) * aspect, dy = top.y - cen.y, l = Math.hypot(dx, dy) || 1;
    return { x: top.x + dx / l * rotOff / aspect, y: top.y + dy / l * rotOff };
  };
  if (tool === 'move') return [...c.map((at, i) => ({ kind: 'corner' as const, i, at })), ...e.map((at, i) => ({ kind: 'edge' as const, i, at })), { kind: 'rot', i: 0, at: rot() }];
  if (tool === 'rotate') return [{ kind: 'rot', i: 0, at: rot() }, ...c.map((at) => ({ kind: 'rot' as const, i: 0, at }))];
  if (tool === 'skew') return e.map((at, i) => ({ kind: 'skew' as const, i, at }));
  if (tool === 'persp') return c.map((at, i) => ({ kind: 'persp' as const, i, at }));
  if (tool === 'warp') return S.pts.map((at, i) => ({ kind: 'warp' as const, i, at }));
  const M = mapper(S), { l, t, r, b } = S.crop, mu = (l + r) / 2, mv = (t + b) / 2;
  return [[l, t], [r, t], [r, b], [l, b], [mu, t], [r, mv], [mu, b], [l, mv]].map(([u, v], i) => ({ kind: 'crop' as const, i, at: M(u, v) }));
}
export const startDrag = (S: Shape, kind: DragKind, i: number, start: Pt): Drag => ({ kind, i, start, pts0: S.pts.map((q) => ({ ...q })), crop0: { ...S.crop } });
/** Did the drag change anything? (a press that moved nothing need not be an undo step) */
export const dragChanged = (S: Shape, d: Drag) => JSON.stringify(S.pts) !== JSON.stringify(d.pts0) || JSON.stringify(S.crop) !== JSON.stringify(d.crop0);

/** Carry a drag on to point p. lock: keep the shape when sizing; shift: straight moves and 15° turns.
 *  Returns the angle turned (degrees) for a turn, so the tab can say it. */
export function dragTo(S: Shape, d: Drag, p: Pt, o: { aspect?: number; lock?: boolean; shift?: boolean } = {}): number | undefined {
  const A = o.aspect ?? 1, D = (q: Pt) => ({ x: q.x * A, y: q.y }), U = (q: Pt) => ({ x: q.x / A, y: q.y });
  const P0 = d.pts0, q0 = [P0[0], P0[3], P0[15], P0[12]], lock = !!o.lock;
  if (d.kind === 'move') {
    let dx = p.x - d.start.x, dy = p.y - d.start.y;
    if (o.shift) { if (Math.abs(dx * A) > Math.abs(dy)) dy = 0; else dx = 0; }
    S.pts = P0.map((q) => ({ x: q.x + dx, y: q.y + dy }));
  } else if (d.kind === 'corner' || d.kind === 'edge') {
    // size about the opposite corner / edge, along the shape's own sides (works when turned or skewed too)
    const Q = q0.map(D), ex = { x: Q[1].x - Q[0].x, y: Q[1].y - Q[0].y }, ey = { x: Q[3].x - Q[0].x, y: Q[3].y - Q[0].y };
    const det = ex.x * ey.y - ex.y * ey.x || 1e-9;
    const ab = (q: Pt) => ({ a: (q.x * ey.y - q.y * ey.x) / det, b: (ex.x * q.y - ex.y * q.x) / det });
    const em = [mid(Q[0], Q[1]), mid(Q[1], Q[2]), mid(Q[2], Q[3]), mid(Q[3], Q[0])];
    const anchor = d.kind === 'corner' ? Q[(d.i + 2) % 4] : em[(d.i + 2) % 4];
    const from = d.kind === 'corner' ? Q[d.i] : em[d.i], to = D(p);
    const h0 = ab({ x: from.x - anchor.x, y: from.y - anchor.y }), h1 = ab({ x: to.x - anchor.x, y: to.y - anchor.y });
    let sx = h0.a ? h1.a / h0.a : 1, sy = h0.b ? h1.b / h0.b : 1;
    if (d.kind === 'edge') { if (d.i % 2 === 0) sx = lock ? Math.abs(sy) : 1; else sy = lock ? Math.abs(sx) : 1; }
    else if (lock) { const s = (h1.a * h0.a + h1.b * h0.b) / ((h0.a * h0.a + h0.b * h0.b) || 1); sx = sy = s; }
    S.pts = P0.map((q) => { const v = ab({ x: D(q).x - anchor.x, y: D(q).y - anchor.y }); return U({ x: anchor.x + sx * v.a * ex.x + sy * v.b * ey.x, y: anchor.y + sx * v.a * ex.y + sy * v.b * ey.y }); });
  } else if (d.kind === 'rot') {
    const c = D({ x: (q0[0].x + q0[1].x + q0[2].x + q0[3].x) / 4, y: (q0[0].y + q0[1].y + q0[2].y + q0[3].y) / 4 });
    const a0 = Math.atan2(D(d.start).y - c.y, D(d.start).x - c.x), a1 = Math.atan2(D(p).y - c.y, D(p).x - c.x);
    let a = a1 - a0; if (o.shift) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
    const cs = Math.cos(a), sn = Math.sin(a);
    S.pts = P0.map((q) => { const v = D(q); return U({ x: c.x + (v.x - c.x) * cs - (v.y - c.y) * sn, y: c.y + (v.x - c.x) * sn + (v.y - c.y) * cs }); });
    return Math.round(a * 180 / Math.PI);
  } else if (d.kind === 'skew') {
    const pair = [[0, 1], [1, 2], [2, 3], [3, 0]][d.i], Ap = q0[pair[0]], Bp = q0[pair[1]];
    const dir = D({ x: Bp.x - Ap.x, y: Bp.y - Ap.y }), l = Math.hypot(dir.x, dir.y) || 1, mv = D({ x: p.x - d.start.x, y: p.y - d.start.y });
    const t = (mv.x * dir.x + mv.y * dir.y) / l, off = U({ x: dir.x / l * t, y: dir.y / l * t });
    setCorners(S, q0.map((q, k) => (k === pair[0] || k === pair[1] ? { x: q.x + off.x, y: q.y + off.y } : { ...q })));
  } else if (d.kind === 'persp') {
    setCorners(S, q0.map((q, k) => (k === d.i ? { x: q.x + p.x - d.start.x, y: q.y + p.y - d.start.y } : { ...q })));
  } else if (d.kind === 'warp') {
    S.pts = P0.map((q, k) => (k === d.i ? { x: q.x + p.x - d.start.x, y: q.y + p.y - d.start.y } : { ...q })); S.warped = true;
  } else if (d.kind === 'crop') {
    const { u, v } = unmap(S, p), c = { ...d.crop0 }, g = 0.02, cl = (x: number) => Math.max(0, Math.min(1, x));
    const setL = () => { c.l = Math.min(cl(u), c.r - g); }, setR = () => { c.r = Math.max(cl(u), c.l + g); };
    const setT = () => { c.t = Math.min(cl(v), c.b - g); }, setB = () => { c.b = Math.max(cl(v), c.t + g); };
    [[setL, setT], [setR, setT], [setR, setB], [setL, setB], [setT], [setR], [setB], [setL]][d.i].forEach((f) => f());
    S.crop = c;
  }
  return undefined;
}
