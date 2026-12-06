// DVE: vision mixer wipes. A period pattern generator made a shape signal from the scan position and compared it with
// the fader level: where the shape is below the level you see B, above it A, with an optional soft edge and a
// coloured border on the edge. Here each pattern is a function g(x, y) from 0 to 1 over the picture, the SMPTE codes
// as SMIL 2.1 draws them (D.wipes; the shapes of the less common codes are our reading of the SMIL drawings and are
// labelled approximate). Modifiers: soft, border (+ colour), position, aspect, replicate, reverse, rotary angle and
// a modulated (wavy) edge (D.wipe_modifiers).
import { WipeSettings } from './types';
import { lumaShape } from './lumas';

export interface WipeInfo { code: number; name: string; family: string; approx?: boolean }
type G = (x: number, y: number) => number; // x 0..1 left to right, y 0..1 top to bottom, over the 4:3 picture

const ASPECT = 4 / 3;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const frac = (v: number) => v - Math.floor(v);

// ---------- helpers for centred shapes (an "iris": grows from a centre point) ----------
/** A regular polygon gauge: 1 on the polygon of apothem 1, with a vertex pointing at angle `rot` (radians, 0 = up). */
function polygon(n: number, rot: number) {
  const normals: [number, number][] = [];
  for (let k = 0; k < n; k++) { const a = rot + Math.PI / n + (2 * Math.PI * k) / n; normals.push([Math.sin(a), Math.cos(a)]); }
  return (p: number, q: number) => { let m = -Infinity; for (const [nx, ny] of normals) m = Math.max(m, nx * p + ny * q); return m; };
}
/** A star gauge with `n` points and inner radius `inner` (outer 1). */
function star(n: number, inner: number) {
  return (p: number, q: number) => {
    const r = Math.hypot(p, q); if (r === 0) return 0;
    const a = Math.atan2(p, q), seg = (2 * Math.PI) / n;
    const u = Math.abs(frac(a / seg + 0.5) - 0.5) * 2; // 0 at a point, 1 between points
    // radius of the star outline in this direction (straight edges between point and notch)
    const half = seg / 2, ang = u * half;
    const px = 1, py = 0, nx = inner * Math.cos(half), ny = inner * Math.sin(half);
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const ex = nx - px, ey = ny - py, den = dx * ey - dy * ex;
    const s = den !== 0 ? (px * ey - py * ex) / den : 1;
    return r / s;
  };
}
type Gauge = (p: number, q: number) => number; // p, q centred, p across (height units), q UP
const GAUGES: Record<number, Gauge> = {
  101: (p, q) => Math.max(Math.abs(p) / ASPECT, Math.abs(q)),
  102: (p, q) => Math.abs(p) / ASPECT + Math.abs(q),
  103: polygon(3, 0), 104: polygon(3, Math.PI / 2), 105: polygon(3, Math.PI), 106: polygon(3, -Math.PI / 2),
  107: (p, q) => arrow(p, q), 108: (p, q) => arrow(-q, p), 109: (p, q) => arrow(p, -q), 110: (p, q) => arrow(q, -p),
  111: polygon(5, 0), 112: polygon(5, Math.PI), 113: polygon(6, Math.PI / 2), 114: polygon(6, 0),
  119: (p, q) => Math.hypot(p, q), 120: (p, q) => Math.hypot(p / 1.6, q), 121: (p, q) => Math.hypot(p, q / 1.6),
  122: (p, q) => eye(p, q), 123: (p, q) => eye(q, p),
  124: (p, q) => Math.pow(Math.pow(Math.abs(p / 1.6), 4) + Math.pow(Math.abs(q), 4), 0.25),
  125: (p, q) => Math.pow(Math.pow(Math.abs(p), 4) + Math.pow(Math.abs(q / 1.6), 4), 0.25),
  127: star(4, 0.45), 128: star(5, 0.45), 129: star(6, 0.5),
  130: (p, q) => heart(p, q), 131: (p, q) => keyhole(p, q),
};
function arrow(p: number, q: number) { // an arrow head pointing up: a triangle with a V cut from its base
  const tri = polygon(3, 0)(p, q);
  const notch = -q * 1.2 - Math.abs(p) * 0.2 + 0.1; // the cut from below
  return Math.max(tri, Math.min(tri + 0.6, notch + 0.6));
}
function eye(p: number, q: number) { // two circle arcs meeting in points left and right
  const c = 0.8, R = Math.hypot(1, c);
  return Math.max(Math.hypot(p, q - c), Math.hypot(p, q + c)) / R;
}
function heart(p: number, q: number) {
  const r = Math.hypot(p, q); if (r === 0) return 0;
  const a = Math.atan2(p, q); // 0 = up
  const rr = 0.6 + 0.4 * Math.abs(Math.sin(a)) - 0.25 * Math.cos(a) + 0.35 * Math.pow(Math.max(0, -Math.cos(a)), 3);
  return r / Math.max(0.2, rr);
}
function keyhole(p: number, q: number) {
  const circle = Math.hypot(p, q - 0.35) / 0.55;
  const foot = Math.max(Math.abs(p) / (0.25 + 0.25 * clamp01(-(q - 0.3) / 1.2)), (-q + 0.3) / 1.2, (q - 0.3) / 0.6 + 0.5);
  return Math.min(circle, foot);
}

// ---------- angles for the clock family ----------
const TAU = 2 * Math.PI;
/** Angle from `start` (radians, 0 = up, clockwise positive) of the point (p, q up), as 0..1 of a full turn. */
function turn(p: number, q: number, start = 0, cw = true) {
  let a = Math.atan2(p, q) - start; if (!cw) a = -a;
  return frac(a / TAU);
}

// ---------- matrix (cell by cell) patterns ----------
const COLS = 8, ROWS = 6;
function snakeOrder(kind: 'h' | 'v' | 'd', cols = COLS, rows = ROWS): number[][] {
  const o: number[][] = Array.from({ length: rows }, () => new Array(cols).fill(0));
  let k = 0;
  if (kind === 'h') for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) o[r][r % 2 ? cols - 1 - c : c] = k++;
  else if (kind === 'v') for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) o[c % 2 ? rows - 1 - r : r][c] = k++;
  else for (let s = 0; s < cols + rows - 1; s++) {
    const cells: [number, number][] = [];
    for (let r = 0; r < rows; r++) { const c = s - r; if (c >= 0 && c < cols) cells.push([r, c]); }
    if (s % 2) cells.reverse();
    for (const [r, c] of cells) o[r][c] = k++;
  }
  return o;
}
function spiralOrder(cols = COLS, rows = ROWS, cw = true): number[][] {
  const o: number[][] = Array.from({ length: rows }, () => new Array(cols).fill(-1));
  let r = 0, c = 0, dr = 0, dc = 1, k = 0;
  if (!cw) { dr = 1; dc = 0; }
  for (let i = 0; i < cols * rows; i++) {
    o[r][c] = k++;
    const nr = r + dr, nc = c + dc;
    if (nr < 0 || nr >= rows || nc < 0 || nc >= cols || o[nr][nc] >= 0) { // turn
      if (cw) [dr, dc] = [dc, -dr]; else [dr, dc] = [-dc, dr];
    }
    r += dr; c += dc;
  }
  return o;
}
function flipOrder(o: number[][], h: boolean, v: boolean) {
  const rows = o.length;
  return o.map((_, r) => (h ? [...o[v ? rows - 1 - r : r]].reverse() : [...o[v ? rows - 1 - r : r]]));
}
function matrix(order: number[][]): G {
  const rows = order.length, cols = order[0].length, n = rows * cols;
  return (x, y) => {
    const c = Math.min(cols - 1, Math.floor(x * cols)), r = Math.min(rows - 1, Math.floor(y * rows));
    return (order[r][c] + frac(x * cols)) / n; // each cell wipes left to right in its turn
  };
}
/** Run `g` in a sub-rectangle (for parallel snakes and box spirals): several patterns side by side, all at once. */
function tiles(nx: number, ny: number, make: (i: number, j: number) => G): G {
  const gs: G[][] = [];
  for (let j = 0; j < ny; j++) { gs.push([]); for (let i = 0; i < nx; i++) gs[j].push(make(i, j)); }
  return (x, y) => {
    const i = Math.min(nx - 1, Math.floor(x * nx)), j = Math.min(ny - 1, Math.floor(y * ny));
    return gs[j][i](frac(x * nx) || (x >= 1 ? 1 : 0), frac(y * ny) || (y >= 1 ? 1 : 0));
  };
}

// ---------- the list ----------
const zig = (v: number, n = 6) => Math.abs(frac(v * n) - 0.5) * 2; // 0..1 sawtooth across
const P: { code: number; name: string; family: string; g?: G; approx?: boolean }[] = [];
const add = (code: number, name: string, family: string, g?: G, approx = false) => P.push({ code, name, family, g, approx });
// edges
add(1, 'Bar, left to right', 'Edge', (x) => x);
add(2, 'Bar, top to bottom', 'Edge', (_x, y) => y);
add(3, 'Box from top left', 'Edge', (x, y) => Math.max(x, y));
add(4, 'Box from top right', 'Edge', (x, y) => Math.max(1 - x, y));
add(5, 'Box from bottom right', 'Edge', (x, y) => Math.max(1 - x, 1 - y));
add(6, 'Box from bottom left', 'Edge', (x, y) => Math.max(x, 1 - y));
add(7, 'Four corners in', 'Edge', (x, y) => Math.max(Math.min(x, 1 - x), Math.min(y, 1 - y)) * 2);
add(8, 'Four boxes out', 'Edge', (x, y) => Math.max(Math.abs(frac(x * 2) - 0.5), Math.abs(frac(y * 2) - 0.5)) * 2, true);
add(21, 'Barn doors, vertical', 'Edge', (x) => Math.abs(x - 0.5) * 2);
add(22, 'Barn doors, horizontal', 'Edge', (_x, y) => Math.abs(y - 0.5) * 2);
add(23, 'Box from top centre', 'Edge', (x, y) => Math.max(Math.abs(x - 0.5) * 2, y));
add(24, 'Box from right centre', 'Edge', (x, y) => Math.max(1 - x, Math.abs(y - 0.5) * 2));
add(25, 'Box from bottom centre', 'Edge', (x, y) => Math.max(Math.abs(x - 0.5) * 2, 1 - y));
add(26, 'Box from left centre', 'Edge', (x, y) => Math.max(x, Math.abs(y - 0.5) * 2));
add(41, 'Diagonal, top left to bottom right', 'Diagonal', (x, y) => (x + y) / 2);
add(42, 'Diagonal, top right to bottom left', 'Diagonal', (x, y) => (1 - x + y) / 2);
add(43, 'Bow tie, vertical', 'Diagonal', (x, y) => (Math.min(y, 1 - y) * 2 + Math.abs(x - 0.5) * 2) / 2);
add(44, 'Bow tie, horizontal', 'Diagonal', (x, y) => (Math.min(x, 1 - x) * 2 + Math.abs(y - 0.5) * 2) / 2);
add(45, 'Diagonal barn doors, bottom left to top right', 'Diagonal', (x, y) => Math.abs(x + y - 1));
add(46, 'Diagonal barn doors, top left to bottom right', 'Diagonal', (x, y) => Math.abs(x - y));
add(47, 'Cross (double barn doors)', 'Diagonal', (x, y) => Math.min(Math.abs(x - y), Math.abs(x + y - 1)) * 2);
add(48, 'Double diamond', 'Diagonal', (x, y) => Math.abs(Math.abs(x - 0.5) + Math.abs(y - 0.5) - 0.5) * 2);
add(61, 'Vee from the top', 'Vee', (x, y) => (y + Math.abs(x - 0.5)) / 1.5);
add(62, 'Vee from the right', 'Vee', (x, y) => (1 - x + Math.abs(y - 0.5)) / 1.5);
add(63, 'Vee from the bottom', 'Vee', (x, y) => (1 - y + Math.abs(x - 0.5)) / 1.5);
add(64, 'Vee from the left', 'Vee', (x, y) => (x + Math.abs(y - 0.5)) / 1.5);
add(65, 'Barn vee, down', 'Vee', (x, y) => (Math.abs(x - 0.5) * 2 * 0.6 + y * 0.4), true);
add(66, 'Barn vee, left', 'Vee', (x, y) => (Math.abs(y - 0.5) * 2 * 0.6 + (1 - x) * 0.4), true);
add(67, 'Barn vee, up', 'Vee', (x, y) => (Math.abs(x - 0.5) * 2 * 0.6 + (1 - y) * 0.4), true);
add(68, 'Barn vee, right', 'Vee', (x, y) => (Math.abs(y - 0.5) * 2 * 0.6 + x * 0.4), true);
add(71, 'Zigzag, left to right', 'Zigzag', (x, y) => (x * 0.85 + zig(y) * 0.15));
add(72, 'Zigzag, top to bottom', 'Zigzag', (x, y) => (y * 0.85 + zig(x, 8) * 0.15));
add(73, 'Barn zigzag, vertical', 'Zigzag', (x, y) => (Math.abs(x - 0.5) * 2 * 0.85 + zig(y) * 0.15));
add(74, 'Barn zigzag, horizontal', 'Zigzag', (x, y) => (Math.abs(y - 0.5) * 2 * 0.85 + zig(x, 8) * 0.15));
const IRIS: [number, string, boolean?][] = [
  [101, 'Iris, box'], [102, 'Iris, diamond'], [103, 'Triangle, up'], [104, 'Triangle, right'], [105, 'Triangle, down'], [106, 'Triangle, left'],
  [107, 'Arrow head, up', true], [108, 'Arrow head, right', true], [109, 'Arrow head, down', true], [110, 'Arrow head, left', true],
  [111, 'Pentagon, up'], [112, 'Pentagon, down'], [113, 'Hexagon'], [114, 'Hexagon, turned'],
  [119, 'Circle'], [120, 'Oval, wide'], [121, 'Oval, tall'], [122, 'Eye, wide', true], [123, 'Eye, tall', true],
  [124, 'Rounded box, wide'], [125, 'Rounded box, tall'], [127, 'Star, 4 points'], [128, 'Star, 5 points'], [129, 'Star, 6 points'],
  [130, 'Heart', true], [131, 'Keyhole', true],
];
for (const [c, n, a] of IRIS) add(c, n, 'Iris', undefined, !!a);
// clock family (p across, q up, from the centre unless said)
const at = (cx: number, cy: number, f: (p: number, q: number) => number): G => (x, y) => f((x - cx) * ASPECT, cy - y);
add(201, 'Clock, from 12', 'Clock', at(0.5, 0.5, (p, q) => turn(p, q, 0)));
add(202, 'Clock, from 3', 'Clock', at(0.5, 0.5, (p, q) => turn(p, q, Math.PI / 2)));
add(203, 'Clock, from 6', 'Clock', at(0.5, 0.5, (p, q) => turn(p, q, Math.PI)));
add(204, 'Clock, from 9', 'Clock', at(0.5, 0.5, (p, q) => turn(p, q, -Math.PI / 2)));
add(205, 'Two blades, 12 and 6', 'Clock', at(0.5, 0.5, (p, q) => frac(turn(p, q, 0) * 2)));
add(206, 'Two blades, 3 and 9', 'Clock', at(0.5, 0.5, (p, q) => frac(turn(p, q, Math.PI / 2) * 2)));
add(207, 'Four blades', 'Clock', at(0.5, 0.5, (p, q) => frac(turn(p, q, 0) * 4)));
add(211, 'Fan from the top', 'Fan', at(0.5, 0, (p, q) => Math.abs(Math.atan2(p, -q)) / (Math.PI / 2)));
add(212, 'Fan from the right', 'Fan', at(1, 0.5, (p, q) => Math.abs(Math.atan2(q, -p)) / (Math.PI / 2)));
add(213, 'Double fan out, top and bottom', 'Fan', (x, y) => Math.min(at(0.5, 0, (p, q) => Math.abs(Math.atan2(p, -q)))(x, y), at(0.5, 1, (p, q) => Math.abs(Math.atan2(p, q)))(x, y)) / (Math.PI / 2));
add(214, 'Double fan out, left and right', 'Fan', (x, y) => Math.min(at(0, 0.5, (p, q) => Math.abs(Math.atan2(q, p)))(x, y), at(1, 0.5, (p, q) => Math.abs(Math.atan2(q, -p)))(x, y)) / (Math.PI / 2));
add(221, 'Sweep, top', 'Sweep', at(0.5, 0, (p, q) => clamp01((Math.atan2(-q, -p) + 0) / Math.PI)), true);
add(222, 'Sweep, right', 'Sweep', at(1, 0.5, (p, q) => clamp01(Math.atan2(-p, q) / Math.PI)), true);
add(223, 'Sweep, bottom', 'Sweep', at(0.5, 1, (p, q) => clamp01(Math.atan2(q, p) / Math.PI)), true);
add(224, 'Sweep, left', 'Sweep', at(0, 0.5, (p, q) => clamp01(Math.atan2(p, -q) / Math.PI)), true);
add(225, 'Double sweep, parallel vertical', 'Sweep', (x, y) => Math.min(P.find((w) => w.code === 221)!.g!(x, y), P.find((w) => w.code === 223)!.g!(x, y)), true);
add(226, 'Double sweep, parallel diagonal', 'Sweep', (x, y) => Math.min(P.find((w) => w.code === 222)!.g!(x, y), P.find((w) => w.code === 224)!.g!(x, y)), true);
add(227, 'Double sweep, opposite vertical', 'Sweep', (x, y) => Math.min(P.find((w) => w.code === 221)!.g!(x, y), P.find((w) => w.code === 223)!.g!(1 - x, y)), true);
add(228, 'Double sweep, opposite horizontal', 'Sweep', (x, y) => Math.min(P.find((w) => w.code === 222)!.g!(x, y), P.find((w) => w.code === 224)!.g!(x, 1 - y)), true);
add(231, 'Fan, split from the top', 'Fan', at(0.5, 0.5, (p, q) => Math.abs(Math.atan2(p, q)) / Math.PI));
add(232, 'Fan, split from the right', 'Fan', at(0.5, 0.5, (p, q) => Math.abs(Math.atan2(-q, p)) / Math.PI));
add(233, 'Fan, split from the bottom', 'Fan', at(0.5, 0.5, (p, q) => Math.abs(Math.atan2(p, -q)) / Math.PI));
add(234, 'Fan, split from the left', 'Fan', at(0.5, 0.5, (p, q) => Math.abs(Math.atan2(q, -p)) / Math.PI));
add(235, 'Double fan in, top and bottom', 'Fan', at(0.5, 0.5, (p, q) => Math.min(Math.abs(Math.atan2(p, q)), Math.abs(Math.atan2(p, -q))) / (Math.PI / 2)));
add(236, 'Double fan in, left and right', 'Fan', at(0.5, 0.5, (p, q) => Math.min(Math.abs(Math.atan2(-q, p)), Math.abs(Math.atan2(q, -p))) / (Math.PI / 2)));
add(241, 'Corner sweep, top left', 'Sweep', at(0, 0, (p, q) => clamp01(Math.atan2(p, -q) / (Math.PI / 2))));
add(242, 'Corner sweep, bottom left', 'Sweep', at(0, 1, (p, q) => clamp01(Math.atan2(p, q) / (Math.PI / 2))));
add(243, 'Corner sweep, bottom right', 'Sweep', at(1, 1, (p, q) => clamp01(Math.atan2(-p, q) / (Math.PI / 2))));
add(244, 'Corner sweep, top right', 'Sweep', at(1, 0, (p, q) => clamp01(Math.atan2(-p, -q) / (Math.PI / 2))));
add(245, 'Corner sweeps, top left and bottom right', 'Sweep', (x, y) => Math.min(P.find((w) => w.code === 241)!.g!(x, y), P.find((w) => w.code === 243)!.g!(x, y)));
add(246, 'Corner sweeps, bottom left and top right', 'Sweep', (x, y) => Math.min(P.find((w) => w.code === 242)!.g!(x, y), P.find((w) => w.code === 244)!.g!(x, y)));
add(251, 'Saloon doors, top', 'Sweep', (x, y) => Math.min(at(0, 0, (p, q) => Math.atan2(p, -q))(x, y), at(1, 0, (p, q) => Math.atan2(-p, -q))(x, y)) / (Math.PI / 2), true);
add(252, 'Saloon doors, left', 'Sweep', (x, y) => Math.min(at(0, 0, (p, q) => Math.atan2(-q, p))(x, y), at(0, 1, (p, q) => Math.atan2(q, p))(x, y)) / (Math.PI / 2), true);
add(253, 'Saloon doors, bottom', 'Sweep', (x, y) => Math.min(at(0, 1, (p, q) => Math.atan2(p, q))(x, y), at(1, 1, (p, q) => Math.atan2(-p, q))(x, y)) / (Math.PI / 2), true);
add(254, 'Saloon doors, right', 'Sweep', (x, y) => Math.min(at(1, 0, (p, q) => Math.atan2(-q, -p))(x, y), at(1, 1, (p, q) => Math.atan2(q, -p))(x, y)) / (Math.PI / 2), true);
add(261, 'Windscreen, right', 'Sweep', at(0.5, 1.6, (p, q) => clamp01((Math.atan2(p, q) + 0.55) / 1.1)), true);
add(262, 'Windscreen, up', 'Sweep', at(-0.4, 0.5, (p, q) => clamp01((Math.atan2(-q, p) + 0.75) / 1.5)), true);
add(263, 'Windscreen, top and bottom', 'Sweep', (x, y) => Math.min(at(0.5, 1.6, (p, q) => clamp01((Math.atan2(p, q) + 0.55) / 1.1))(x, y), at(0.5, -0.6, (p, q) => clamp01((-Math.atan2(p, -q) + 0.55) / 1.1))(x, y)), true);
add(264, 'Windscreen, left and right', 'Sweep', (x, y) => Math.min(at(-0.4, 0.5, (p, q) => clamp01((Math.atan2(-q, p) + 0.75) / 1.5))(x, y), at(1.4, 0.5, (p, q) => clamp01((Math.atan2(q, -p) + 0.75) / 1.5))(x, y)), true);
// matrix
add(301, 'Snake, across', 'Matrix', matrix(snakeOrder('h')));
add(302, 'Snake, down', 'Matrix', matrix(snakeOrder('v')));
add(303, 'Snake, diagonal from top left', 'Matrix', matrix(snakeOrder('d')));
add(304, 'Snake, diagonal from top right', 'Matrix', matrix(flipOrder(snakeOrder('d'), true, false)));
add(305, 'Snake, diagonal from bottom right', 'Matrix', matrix(flipOrder(snakeOrder('d'), true, true)));
add(306, 'Snake, diagonal from bottom left', 'Matrix', matrix(flipOrder(snakeOrder('d'), false, true)));
add(310, 'Spiral, clockwise from top left', 'Matrix', matrix(spiralOrder()));
add(311, 'Spiral, clockwise from top right', 'Matrix', matrix(flipOrder(spiralOrder(COLS, ROWS, false), true, false)));
add(312, 'Spiral, clockwise from bottom right', 'Matrix', matrix(flipOrder(spiralOrder(), true, true)));
add(313, 'Spiral, clockwise from bottom left', 'Matrix', matrix(flipOrder(spiralOrder(COLS, ROWS, false), false, true)));
add(314, 'Spiral, anticlockwise from top left', 'Matrix', matrix(spiralOrder(COLS, ROWS, false)));
add(315, 'Spiral, anticlockwise from top right', 'Matrix', matrix(flipOrder(spiralOrder(), true, false)));
add(316, 'Spiral, anticlockwise from bottom right', 'Matrix', matrix(flipOrder(spiralOrder(COLS, ROWS, false), true, true)));
add(317, 'Spiral, anticlockwise from bottom left', 'Matrix', matrix(flipOrder(spiralOrder(), false, true)));
add(320, 'Two snakes down, from the top', 'Matrix', tiles(2, 1, (i) => matrix(flipOrder(snakeOrder('v', 4, 6), i === 1, false))), true);
add(321, 'Two snakes up, from the bottom', 'Matrix', tiles(2, 1, (i) => matrix(flipOrder(snakeOrder('v', 4, 6), i === 1, true))), true);
add(322, 'Two snakes, top left and bottom right', 'Matrix', tiles(2, 1, (i) => matrix(flipOrder(snakeOrder('v', 4, 6), i === 1, i === 1))), true);
add(323, 'Two snakes, bottom left and top right', 'Matrix', tiles(2, 1, (i) => matrix(flipOrder(snakeOrder('v', 4, 6), i === 1, i === 0))), true);
add(324, 'Two snakes across, from the left', 'Matrix', tiles(1, 2, (_i, j) => matrix(flipOrder(snakeOrder('h', 8, 3), false, j === 1))), true);
add(325, 'Two snakes across, from the right', 'Matrix', tiles(1, 2, (_i, j) => matrix(flipOrder(snakeOrder('h', 8, 3), true, j === 1))), true);
add(326, 'Two snakes across, top left and bottom right', 'Matrix', tiles(1, 2, (_i, j) => matrix(flipOrder(snakeOrder('h', 8, 3), j === 1, j === 1))), true);
add(327, 'Two snakes across, top right and bottom left', 'Matrix', tiles(1, 2, (_i, j) => matrix(flipOrder(snakeOrder('h', 8, 3), j === 0, j === 1))), true);
add(328, 'Two diagonal snakes, bottom left and top right', 'Matrix', tiles(2, 1, (i) => matrix(flipOrder(snakeOrder('d', 4, 6), i === 1, i === 0))), true);
add(329, 'Two diagonal snakes, top left and bottom right', 'Matrix', tiles(2, 1, (i) => matrix(flipOrder(snakeOrder('d', 4, 6), i === 1, i === 1))), true);
add(340, 'Two spirals, top', 'Matrix', tiles(2, 1, (i) => matrix(flipOrder(spiralOrder(4, 6, i === 0), i === 1, false))), true);
add(341, 'Two spirals, bottom', 'Matrix', tiles(2, 1, (i) => matrix(flipOrder(spiralOrder(4, 6, i === 0), i === 1, true))), true);
add(342, 'Two spirals, left', 'Matrix', tiles(1, 2, (_i, j) => matrix(flipOrder(spiralOrder(8, 3, j === 0), false, j === 1))), true);
add(343, 'Two spirals, right', 'Matrix', tiles(1, 2, (_i, j) => matrix(flipOrder(spiralOrder(8, 3, j === 0), true, j === 1))), true);
add(344, 'Four spirals, top and bottom', 'Matrix', tiles(2, 2, (i, j) => matrix(flipOrder(spiralOrder(4, 3, (i + j) % 2 === 0), i === 1, j === 1))), true);
add(345, 'Four spirals, left and right', 'Matrix', tiles(2, 2, (i, j) => matrix(flipOrder(spiralOrder(4, 3, (i + j) % 2 === 1), i === 1, j === 1))), true);
add(350, 'Waterfall, from the left', 'Matrix', (x, y) => (Math.floor(x * 8) / 8 * 0.5 + y * 0.5));
add(351, 'Waterfall, from the right', 'Matrix', (x, y) => (Math.floor((1 - x) * 8) / 8 * 0.5 + y * 0.5));
add(352, 'Waterfall across, from the top', 'Matrix', (x, y) => (Math.floor(y * 6) / 6 * 0.5 + x * 0.5));
add(353, 'Waterfall across, from the bottom', 'Matrix', (x, y) => (Math.floor((1 - y) * 6) / 6 * 0.5 + x * 0.5));

export const WIPES: WipeInfo[] = P.map(({ code, name, family, approx }) => ({ code, name, family, approx }));

/** Build the pattern for these settings: returns g(x, y) over the picture, 0..1 (before the level comparison). */
export function pattern(w: WipeSettings): G {
  const entry = P.find((p) => p.code === w.code) ?? P[0];
  const rep = Math.max(1, Math.round(w.replicate));
  const rot = w.angle * TAU, cr = Math.cos(rot), sr = Math.sin(rot);
  const ox = w.x / 8, oy = -w.y / 6; // pattern centre offset, units -> fraction of the picture
  // turn and offset the picture coordinates (a rotary / positioned pattern)
  const place = (x: number, y: number): [number, number] => {
    let px = (x - 0.5 - ox) * ASPECT, py = y - 0.5 - oy;
    if (rot) { const a = px * cr + py * sr, b = -px * sr + py * cr; px = a; py = b; }
    return [px / ASPECT + 0.5, py + 0.5];
  };
  let g: G;
  const luma = lumaShape(w);
  if (luma || entry.g) {
    const base = luma ?? entry.g!;
    g = rep > 1 ? (x, y) => base(frac(x * rep), frac(y * rep)) : base;
    if (rot || ox || oy) { const inner = g; g = (x, y) => { const [a, b] = place(x, y); return inner(clamp01(a), clamp01(b)); }; }
  } else {
    const gauge = GAUGES[entry.code];
    const asp = Math.max(0.05, w.aspect);
    const raw = (x: number, y: number) => {
      let cx = 0.5 + ox, cy = 0.5 + oy, xx = x, yy = y;
      if (rep > 1) { xx = frac(x * rep); yy = frac(y * rep); cx = 0.5; cy = 0.5; }
      let p = (xx - cx) * ASPECT, q = cy - yy;
      if (rot) { const a = p * cr - q * sr, b = p * sr + q * cr; p = a; q = b; }
      return gauge(p / asp, q);
    };
    // normalise so the pattern just covers the picture's (or one tile's) farthest corner at level 1
    let m = 1e-6;
    const lim = rep > 1 ? 1 / rep : 1;
    for (const [x, y] of [[0, 0], [lim, 0], [0, lim], [lim, lim], [lim / 2, 0], [0, lim / 2], [lim, lim / 2], [lim / 2, lim]]) m = Math.max(m, raw(Math.min(x, 0.99999 * lim), Math.min(y, 0.99999 * lim)));
    if (rep === 1) for (let i = 0; i <= 16; i++) { m = Math.max(m, raw(i / 16, 0), raw(i / 16, 0.99999), raw(0, i / 16), raw(0.99999, i / 16)); }
    g = (x, y) => raw(x, y) / m;
  }
  if (w.wave) { const inner = g; g = (x, y) => inner(x, y) + w.wave * Math.sin(TAU * 6 * (x * ASPECT + y) / 2); }
  if (w.reverse) { const inner = g; g = (x, y) => 1 - inner(x, y); }
  return g;
}

/** Where the wipe edge is at time t (0..1) so the picture is all A at 0 and all B at 1, edge and border included. */
export function wipeLevel(w: WipeSettings, t: number) {
  const m = w.soft / 2 + w.border / 2 + Math.abs(w.wave) + 1e-4;
  return -m + t * (1 + 2 * m);
}
