// TEXTURE tools: the starter smart materials. Eight tiling materials made by our own code from noise and simple shapes:
// brick, plaster, wood planks, concrete, rusty metal, floor tile, fabric and cobblestone. No picture from any other
// product is used, so there is nothing to credit or license (ticket R5 covers the CC0 photo sets that T11 imports).
// Each one fills Colour, Height, Roughness, Metal and AO. Every pattern repeats without a seam at its own size.
import { fbm, vnoise, worley, hash } from '../noise';
import { blur } from '../filters';
import { hexRgb } from '../composite';
import { Layer, MapId, TextureSet, newLayer, setWorkflow, workflowOf } from '../set';
import { MaterialPic, projectMaterial } from './projection';

export interface SmartOpts { seed: number; scale: number; wear: number; colours: string[] }
/** One pixel of a material: colour, height, roughness, metal (all 0..1). */
interface Px { r: number; g: number; b: number; h: number; rough: number; metal: number }
export interface SmartMaterial {
  id: string; name: string; about: string;
  swatches: [string, string][];          // what each colour box is for, and its start value
  px: (u: number, v: number, o: SmartOpts, c: number[][]) => Px;
}

const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / ((b - a) || 1e-6))); return t * t * (3 - 2 * t); };
const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const px = (c: number[], h: number, rough: number, metal = 0): Px => ({ r: c[0], g: c[1], b: c[2], h, rough, metal });
const mod = (v: number, n: number) => ((v % n) + n) % n;
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
const cells = (n: number, scale: number) => Math.max(1, Math.round(n * scale));

export const SMART: SmartMaterial[] = [
  { id: 'brick', name: 'Brick wall', about: 'Running-bond bricks with mortar. Wear chips the edges and darkens the mortar.', swatches: [['Brick', '#9a4a36'], ['Brick, other batch', '#7a3a2c'], ['Mortar', '#a8a39a']],
    px: (u, v, o, c) => {
      const cols = cells(3, o.scale), rows = even(7 * o.scale), r = Math.floor(v * rows), fu = u * cols + (r % 2 ? 0.5 : 0), col = Math.floor(fu);
      const lx = fu - col, ly = v * rows - r, e = Math.min(Math.min(lx, 1 - lx) / cols, Math.min(ly, 1 - ly) / rows), mortar = 0.012 / Math.sqrt(o.scale);
      const id = hash(((col % cols) + cols) % cols, mod(r, rows), o.seed), grain = fbm(u, v, 24 * o.scale, 4, o.seed), brick = sstep(mortar, mortar * 2.2, e + (grain - 0.5) * 0.006 * (1 + o.wear * 3));
      const colour = mix(mix(c[0], c[1], id), c[2], 1 - brick), shade = 0.85 + grain * 0.3;
      return px(colour.map((x, i) => Math.min(1, x * (i < 3 ? shade : 1))), 0.15 + brick * (0.55 + (grain - 0.5) * 0.2), 0.8 + (1 - brick) * 0.12);
    } },
  { id: 'plaster', name: 'Plaster wall', about: 'Painted or limewashed plaster with soft hand marks and fine grit.', swatches: [['Plaster', '#d8d2c4'], ['Stain', '#b9b09c'], ['Unused', '#000000']],
    px: (u, v, o, c) => {
      const blot = fbm(u, v, 3 * o.scale, 5, o.seed), fine = fbm(u, v, 48 * o.scale, 3, o.seed + 9), stain = sstep(0.45, 0.8, blot) * (0.25 + o.wear * 0.75);
      return px(mix(c[0], c[1], stain).map((x) => x * (0.96 + fine * 0.08)), 0.5 + (blot - 0.5) * 0.25 + (fine - 0.5) * 0.12, 0.88 - fine * 0.08);
    } },
  { id: 'planks', name: 'Wood planks', about: 'Boards with grain, knots and dark gaps.', swatches: [['Light wood', '#a8794a'], ['Dark wood', '#6b4527'], ['Gap', '#1e140c']],
    px: (u, v, o, c) => {
      const n = cells(5, o.scale), b = Math.floor(u * n), lu = u * n - b, bm = mod(b, n), id = hash(bm, 3, o.seed);
      const wob = vnoise(u * 6 * o.scale, v * 2, cells(6, o.scale), 2, o.seed + bm) * 0.8, ring = 0.5 + 0.5 * Math.sin((lu * 5 + wob * 5 + id * 9) * Math.PI * 2 * 0.5 + vnoise(u * 3, v * 1, 3, 1, o.seed) * 6);
      const fibre = vnoise(u * 80 * o.scale, v * 4, cells(80, o.scale), 4, o.seed + 5), gap = sstep(0.0, 0.025, Math.min(lu, 1 - lu));
      const col = mix(mix(c[0], c[1], ring * 0.6 + id * 0.4), c[2], 1 - gap);
      return px(col.map((x) => x * (0.9 + fibre * 0.2)), gap * (0.6 + fibre * 0.1 - o.wear * 0.05 * ring), 0.65 + (1 - gap) * 0.3 - ring * 0.1);
    } },
  { id: 'concrete', name: 'Concrete', about: 'Poured concrete with pits, hairline cracks and damp stains.', swatches: [['Concrete', '#8e8d89'], ['Damp', '#5f625f'], ['Unused', '#000000']],
    px: (u, v, o, c) => {
      const big = fbm(u, v, 4 * o.scale, 5, o.seed), fine = fbm(u, v, 64 * o.scale, 3, o.seed + 3), [f1, f2] = worley(u, v, cells(14, o.scale), o.seed, 1);
      const pit = sstep(0.05, 0.0, f1) * (0.4 + o.wear * 0.6) * (hash(mod(Math.floor(u * 97), 97), mod(Math.floor(v * 97), 97), o.seed) > 0.55 ? 1 : 0.3);
      const crack = sstep(0.025, 0, f2 - f1) * o.wear * 0.7, damp = sstep(0.5, 0.85, fbm(u, v, 2 * o.scale, 4, o.seed + 21)) * o.wear;
      return px(mix(c[0], c[1], damp).map((x) => x * (0.92 + big * 0.12 + (fine - 0.5) * 0.1) * (1 - pit * 0.35 - crack * 0.4)), 0.55 + (big - 0.5) * 0.2 + (fine - 0.5) * 0.12 - pit * 0.3 - crack * 0.35, 0.82 + fine * 0.1 - damp * 0.15);
    } },
  { id: 'rustmetal', name: 'Rusty metal', about: 'Steel plate that rusts where wear is high. Rust is not metal, the steel is.', swatches: [['Steel', '#8d9196'], ['Rust', '#8a4a22'], ['Dark rust', '#4a2412']],
    px: (u, v, o, c) => {
      const patch = fbm(u, v, 3 * o.scale, 5, o.seed, 0.55), fine = fbm(u, v, 40 * o.scale, 4, o.seed + 4, 0.55, true), rust = sstep(0.62 - o.wear * 0.3, 0.8 - o.wear * 0.3, patch + (fine - 0.5) * 0.2);
      const scratch = vnoise(u * 160 * o.scale, v * 3, cells(160, o.scale), 3, o.seed + 8), steel = c[0].map((x) => x * (0.88 + scratch * 0.2));
      return px(mix(steel, mix(c[1], c[2], fine), rust), 0.5 + rust * (fine - 0.5) * 0.5 + (scratch - 0.5) * 0.05, 0.3 + rust * 0.6 + scratch * 0.1, 1 - sstep(0.4, 0.6, rust));
    } },
  { id: 'tile', name: 'Floor tile', about: 'Square glazed tiles with grout, in a chequer of two colours.', swatches: [['Tile A', '#d6d0c0'], ['Tile B', '#3a4a52'], ['Grout', '#8a8780']],
    px: (u, v, o, c) => {
      const n = even(6 * o.scale), tx = Math.floor(u * n), ty = Math.floor(v * n), lx = u * n - tx, ly = v * n - ty, e = Math.min(lx, 1 - lx, ly, 1 - ly) / n;
      const tile = sstep(0.006, 0.012, e), dirt = fbm(u, v, 30 * o.scale, 4, o.seed), id = hash(mod(tx, n), mod(ty, n), o.seed);
      const col = mix((tx + ty) % 2 ? c[1] : c[0], c[2], 1 - tile);
      return px(col.map((x) => x * (0.94 + id * 0.06) * (1 - (1 - tile) * dirt * 0.2 * o.wear)), tile * (0.62 + (id - 0.5) * 0.04), 0.14 + (1 - tile) * 0.7 + dirt * 0.15 * o.wear);
    } },
  { id: 'fabric', name: 'Woven fabric', about: 'Plain weave: over-and-under threads with a little fuzz.', swatches: [['Thread', '#6f7f9a'], ['Thread, dyed', '#566783'], ['Unused', '#000000']],
    px: (u, v, o, c) => {
      const n = cells(48, o.scale), a = Math.sin(u * n * Math.PI * 2), b = Math.sin(v * n * Math.PI * 2), over = ((Math.floor(u * n) + Math.floor(v * n)) % 2) ? a : b;
      const fuzz = vnoise(u * n * 2, v * n * 2, n * 2, n * 2, o.seed), tone = 0.5 + 0.5 * over;
      return px(mix(c[0], c[1], hash(mod(Math.floor(u * n), n), mod(Math.floor(v * n), n), o.seed)).map((x) => x * (0.75 + tone * 0.35 + (fuzz - 0.5) * 0.1)), 0.35 + tone * 0.4, 0.88 - fuzz * 0.1);
    } },
  { id: 'cobble', name: 'Cobblestone', about: 'Rounded stones with dark gaps, like a village road.', swatches: [['Stone', '#7d7b74'], ['Stone, other', '#5c5a55'], ['Gap', '#2a2823']],
    px: (u, v, o, c) => {
      const [f1, f2, id] = worley(u, v, cells(8, o.scale), o.seed, 0.9), d = (f2 - f1), top = sstep(0.0, 0.22, d), grain = fbm(u, v, 40 * o.scale, 4, o.seed + 2), sid = (id * 1.7) % 1;
      const col = mix(mix(c[0], c[1], sid), c[2], 1 - sstep(0.02, 0.1, d));
      return px(col.map((x) => x * (0.85 + grain * 0.3)), Math.pow(top, 0.6) * (0.7 + (grain - 0.5) * 0.15), 0.75 + (1 - top) * 0.2);
    } },
];
export const smartById = (id: string) => SMART.find((m) => m.id === id);
export const smartDefaults = (m: SmartMaterial): SmartOpts => ({ seed: 1, scale: 1, wear: 0.4, colours: m.swatches.map((x) => x[1]) });

/** Render a material as flat pictures of `size` pixels square. It repeats at that size. */
export function renderSmart(m: SmartMaterial, size: number, o: SmartOpts = smartDefaults(m)): MaterialPic {
  const n = size * size, col = new Float32Array(n * 4), hgt = new Float32Array(n * 2), rgh = new Float32Array(n * 2), mtl = new Float32Array(n * 2), hh = new Float32Array(n);
  const c = o.colours.map(hexRgb);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const p = m.px((x + 0.5) / size, (y + 0.5) / size, o, c), i = y * size + x;
    col[i * 4] = p.r; col[i * 4 + 1] = p.g; col[i * 4 + 2] = p.b; col[i * 4 + 3] = 1;
    hh[i] = Math.min(1, Math.max(0, p.h)); hgt[i * 2] = hh[i]; hgt[i * 2 + 1] = 1;
    rgh[i * 2] = Math.min(1, Math.max(0.04, p.rough)); rgh[i * 2 + 1] = 1; mtl[i * 2] = p.metal; mtl[i * 2 + 1] = 1;
  }
  // AO: how far each point sits below its surroundings, wrapped so the tile stays seamless
  const around = blur(hh, size, size, 1, Math.max(2, size / 40), true), ao = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { ao[i * 2] = Math.min(1, Math.max(0, 1 - Math.max(0, around[i] - hh[i]) * 3)); ao[i * 2 + 1] = 1; }
  return { w: size, h: size, maps: { color: col, height: hgt, rough: rgh, metal: mtl, ao } };
}

/** Add a smart material to a set as one material paint layer. Returns the layer, and the maps the set has switched off (skipped). */
export function applySmart(s: TextureSet, m: SmartMaterial, o: SmartOpts, size = Math.min(1024, s.w, s.h)): { layer: Layer; skipped: MapId[] } {
  const pic = renderSmart(m, size, o), layer = newLayer(s, m.name);
  layer.material = true;
  s.layers.push(layer);
  projectMaterial(s, layer, pic, { anchor: { x: s.w / 2, y: s.h / 2 }, xf: { dx: 0, dy: 0, scale: 1, turn: 0 }, repeat: true });
  setWorkflow(s, workflowOf(s));
  return { layer, skipped: (Object.keys(pic.maps) as MapId[]).filter((k) => !s.maps.includes(k)) };
}
