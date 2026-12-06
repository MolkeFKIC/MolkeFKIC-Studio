// TEXTURE tab: the texture set. One document holds every map of one material, painted in layers.
// A hand-painted prop needs only Colour; a PBR set switches on Height, Roughness, Metal, AO, Emission and Normal.
// Each layer can paint into any of the switched-on maps at once (like a material brush), with one mask and one
// opacity for all of them. Maps that a layer never touched cost nothing.
import { Plane, Bits, Rect } from './plane';

export type MapId = 'color' | 'height' | 'rough' | 'metal' | 'ao' | 'emit' | 'normal';
export interface MapInfo { id: MapId; name: string; short: string; c: 2 | 4; srgb: boolean; base: number[]; help: string }
/** Every map a set can have. Scalar maps keep (value, coverage); colour maps keep (r, g, b, coverage). */
export const MAPS: MapInfo[] = [
  { id: 'color', name: 'Colour', short: 'Col', c: 4, srgb: true, base: [0.78, 0.74, 0.68, 1], help: 'Base colour (albedo). sRGB. Its see-through is the texture\'s alpha when you export with alpha kept.' },
  { id: 'height', name: 'Height', short: 'Hgt', c: 2, srgb: false, base: [0.5, 1], help: 'Bumps: white is up, black is down, 50 % grey is flat. The normal map is made from it.' },
  { id: 'rough', name: 'Roughness', short: 'Rgh', c: 2, srgb: false, base: [0.7, 1], help: 'Black = glossy, white = matt. (Unity\'s "smoothness" is this upside down; export flips it for you.)' },
  { id: 'metal', name: 'Metal', short: 'Mtl', c: 2, srgb: false, base: [0, 1], help: 'White = bare metal, black = everything else. Keep it nearly black or white.' },
  { id: 'ao', name: 'Ambient occlusion', short: 'AO', c: 2, srgb: false, base: [1, 1], help: 'Contact shadow in creases: white = open, dark = tucked away.' },
  { id: 'emit', name: 'Emission', short: 'Emi', c: 4, srgb: true, base: [0, 0, 0, 1], help: 'Glow: black = none. Lit signs, fullbright colours, embers.' },
  { id: 'normal', name: 'Normal (extra)', short: 'Nrm', c: 4, srgb: false, base: [0.5, 0.5, 1, 1], help: 'Extra normal detail you import or paint, laid on top of the normal made from Height. OpenGL style (green up).' },
];
export const mapInfo = (id: MapId) => MAPS.find((m) => m.id === id)!;

export type Blend = 'normal' | 'multiply' | 'screen' | 'overlay' | 'softlight' | 'hardlight' | 'add' | 'subtract' | 'darken' | 'lighten'
  | 'dodge' | 'burn' | 'difference' | 'divide' | 'hue' | 'saturation' | 'colour' | 'luminosity' | 'replace';
export const BLENDS: [Blend, string][] = [
  ['normal', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['softlight', 'Soft light'],
  ['hardlight', 'Hard light'], ['add', 'Add (linear dodge)'], ['subtract', 'Subtract'], ['darken', 'Darken'], ['lighten', 'Lighten'],
  ['dodge', 'Colour dodge'], ['burn', 'Colour burn'], ['difference', 'Difference'], ['divide', 'Divide'], ['hue', 'Hue'],
  ['saturation', 'Saturation'], ['colour', 'Colour'], ['luminosity', 'Luminosity'], ['replace', 'Replace'],
];

export type AdjustKind = 'levels' | 'hsl' | 'brightness' | 'balance' | 'invert' | 'threshold' | 'posterise' | 'gradmap' | 'desaturate'
  | 'exposure' | 'vibrance' | 'tint' | 'curves';
export interface Adjust { kind: AdjustKind; p: Record<string, number>; colours?: string[] }

export interface Layer {
  id: number; name: string;
  kind: 'paint' | 'adjust' | 'fill';
  visible: boolean; locked: boolean; opacity: number;   // 0..1
  blend: Blend; clip: boolean;                          // clip: only shows where the layer under it is painted
  maps: Partial<Record<MapId, Plane>>;                  // paint layers
  mask: Plane | null;                                   // 1 channel, white = shown
  adjust?: Adjust;                                      // adjustment layers (act on Colour)
  fill?: Partial<Record<MapId, number[]>>;              // fill layers: one value per map, shaped by the mask
  material?: boolean;                                   // a paint layer made by the Materials workflow (generators, smart materials)
  readOnly?: boolean;                                   // locked by the Painted view; the Materials view unlocks it again
  wasLocked?: boolean;                                  // the padlock as it was before the Painted view locked it
  ver: number;
}
export type Workflow = 'painted' | 'materials';

/** One strip of a trim sheet: rows y0..y1 (pixels, top down), with the edge shape its Height gets. */
export interface TrimStrip { name: string; y0: number; y1: number; profile: 'flat' | 'bevel' | 'round' | 'groove' | 'step' | 'ridge'; bevel: number; depth: number }
/** One picture packed into an atlas (pixels, top down). */
export interface AtlasItem { name: string; x: number; y: number; w: number; h: number }
export interface TextureSet {
  name: string; w: number; h: number; bits: Bits;
  maps: MapId[];                                        // switched on, in MAPS order
  base: Partial<Record<MapId, number[]>>;               // the colour under every layer
  layers: Layer[];                                      // bottom first
  tile: 'none' | 'both' | 'x' | 'y';                    // wrap-around painting
  normalStrength: number;                               // height -> normal
  texelPerMetre: number;                                // the texel density you aim at (px/m)
  uvImage?: string;                                     // a UV layout picture (data URL) laid over the canvas
  era?: string;                                         // a palette lock (Stage 5), undefined = open colour
  trims?: TrimStrip[];                                  // trim sheet strips (Tile & Trim)
  atlas?: AtlasItem[];                                  // atlas parts (Atlas packer)
  template?: string;
  workflow?: Workflow;                                  // which view of the one layer stack is open (see workflowOf)
  slot?: string;                                        // the Unity material slot this set is exported for (see slotName)
}

let nextId = 1, V = 1;
export const nv = () => ++V;
export const bumpIds = (n: number) => { if (n >= nextId) nextId = n + 1; };

export function newSet(o: { name: string; w: number; h: number; bits?: Bits; maps?: MapId[]; base?: Partial<Record<MapId, number[]>>; tile?: TextureSet['tile']; template?: string }): TextureSet {
  const s: TextureSet = { name: o.name, w: o.w, h: o.h, bits: o.bits ?? 8, maps: o.maps ?? ['color'], base: {}, layers: [], tile: o.tile ?? 'none',
    normalStrength: 4, texelPerMetre: 512, template: o.template };
  for (const m of MAPS) s.base[m.id] = (o.base?.[m.id] ?? m.base).slice();
  s.layers.push(newLayer(s, 'Layer 1'));
  return s;
}
/** Material layers are the Substance kind: fill and adjustment layers, and paint layers a generator or smart material made. */
export const isMaterialLayer = (L: Layer) => L.kind !== 'paint' || !!L.material;
/** The open workflow. A set saved before the switch existed opens in Materials when it holds material layers, so nothing locks by surprise. */
export const workflowOf = (s: TextureSet): Workflow => s.workflow ?? (s.layers.some(isMaterialLayer) ? 'materials' : 'painted');
/**
 * Switch the view of the one layer stack. Painted locks every material layer so it reads as a flat picture;
 * Materials gives each padlock back as it was. No pixel, mask or setting changes, so the flattened maps stay the same.
 */
export function setWorkflow(s: TextureSet, w: Workflow) {
  s.workflow = w;
  for (const L of s.layers) {
    if (w === 'painted' && isMaterialLayer(L) && !L.readOnly) { L.wasLocked = L.locked; L.locked = true; L.readOnly = true; L.ver = nv(); }
    else if (w === 'materials' && L.readOnly) { releaseLayer(L); L.ver = nv(); }
  }
}
/** Give back the padlock the Painted view took. */
export function releaseLayer(L: Layer) { L.locked = L.wasLocked ?? false; delete L.readOnly; delete L.wasLocked; }
export function newLayer(_s: TextureSet, name: string, kind: Layer['kind'] = 'paint'): Layer {
  return { id: nextId++, name, kind, visible: true, locked: false, opacity: 1, blend: 'normal', clip: false, maps: {}, mask: null, ver: nv() };
}
/** The plane a layer paints into for a map (made on first use). */
export function planeOf(s: TextureSet, L: Layer, m: MapId): Plane {
  let p = L.maps[m];
  if (!p) { p = new Plane(s.w, s.h, mapInfo(m).c, s.bits); L.maps[m] = p; }
  return p;
}
/** A copy of the layer that shares pixels until either side paints (History, duplicate). */
export function forkLayer(L: Layer, newId = false): Layer {
  const maps: Layer['maps'] = {};
  for (const k of Object.keys(L.maps) as MapId[]) maps[k] = L.maps[k]!.fork();
  return { ...L, id: newId ? nextId++ : L.id, maps, mask: L.mask ? L.mask.fork() : null,
    adjust: L.adjust ? { kind: L.adjust.kind, p: { ...L.adjust.p }, colours: L.adjust.colours?.slice() } : undefined,
    fill: L.fill ? JSON.parse(JSON.stringify(L.fill)) : undefined, ver: nv() };
}
export function forkSet(s: TextureSet): TextureSet {
  return { ...s, trims: s.trims?.map((x) => ({ ...x })), atlas: s.atlas?.map((x) => ({ ...x })), maps: s.maps.slice(), base: JSON.parse(JSON.stringify(s.base)), layers: s.layers.map((L) => forkLayer(L)) };
}
/** Same set at another bit depth (8-bit for hand-painted, 16-bit for smooth height and PBR). */
export function setBits(s: TextureSet, bits: Bits) {
  if (s.bits === bits) return;
  s.bits = bits;
  for (const L of s.layers) {
    for (const k of Object.keys(L.maps) as MapId[]) L.maps[k] = L.maps[k]!.convert(bits);
    if (L.mask) L.mask = L.mask.convert(bits);
    L.ver = nv();
  }
}
/** Change the canvas size: every layer is resampled (bilinear) to the new size. */
export function resizeSet(s: TextureSet, w: number, h: number) {
  const rs = (p: Plane) => { const f = p.toFloat(), o = new Float32Array(w * h * p.c), c = p.c;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = (x + 0.5) * p.w / w - 0.5, fy = (y + 0.5) * p.h / h - 0.5;
      const x0 = Math.max(0, Math.floor(fx)), y0 = Math.max(0, Math.floor(fy)), x1 = Math.min(p.w - 1, x0 + 1), y1 = Math.min(p.h - 1, y0 + 1);
      const ax = Math.min(1, Math.max(0, fx - x0)), ay = Math.min(1, Math.max(0, fy - y0));
      for (let k = 0; k < c; k++) {
        const a = f[(y0 * p.w + x0) * c + k] * (1 - ax) + f[(y0 * p.w + x1) * c + k] * ax;
        const b = f[(y1 * p.w + x0) * c + k] * (1 - ax) + f[(y1 * p.w + x1) * c + k] * ax;
        o[(y * w + x) * c + k] = a * (1 - ay) + b * ay;
      }
    }
    const n = new Plane(w, h, c, p.bits); n.fromFloat(o); return n; };
  for (const L of s.layers) {
    for (const k of Object.keys(L.maps) as MapId[]) L.maps[k] = rs(L.maps[k]!);
    if (L.mask) L.mask = rs(L.mask);
    L.ver = nv();
  }
  s.w = w; s.h = h;
}

/** Scale one layer's pictures about (cx, cy), in canvas pixels. The mask and every other layer stay where they are. */
export function scaleLayer(L: Layer, sx: number, sy: number, cx: number, cy: number, smooth: boolean) {
  for (const k of Object.keys(L.maps) as MapId[]) L.maps[k] = L.maps[k]!.scaled(sx, sy, cx, cy, smooth);
  L.ver = nv();
}
/** Keep only the rectangle of this layer's pictures (pixels); what lies outside becomes see-through. The mask stays. */
export function cropLayer(L: Layer, r: Rect) {
  for (const k of Object.keys(L.maps) as MapId[]) L.maps[k] = L.maps[k]!.cropped(r);
  L.ver = nv();
}
/** Burn the mask into the layer's pictures (the mask multiplies their coverage) and remove the mask. */
export function applyMask(L: Layer) {
  if (!L.mask) return;
  const m = L.mask.toFloat(), n = m.length >> 1;
  for (const k of Object.keys(L.maps) as MapId[]) {
    const p = L.maps[k]!, f = p.toFloat(), a = p.c - 1;
    for (let i = 0; i < n; i++) f[i * p.c + a] *= m[i * 2];
    p.fromFloat(f); // copy on write, so earlier History steps keep their pixels
  }
  L.mask = null; L.ver = nv();
}

// ---------- several material slots on one model (T7) ----------
/** One model's texture sets: each has its own layer stack, and each exports into its own group named for its Unity material. */
export interface SetGroup { sets: TextureSet[]; active: number }
export const newGroup = (first: TextureSet): SetGroup => ({ sets: [first], active: 0 });
/** A Unity-safe material name: letters, digits and underscores, never starting with a digit. */
export function slotName(s: TextureSet): string {
  const n = (s.slot || s.name).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return n ? (/^\d/.test(n) ? `M_${n}` : n) : 'Material';
}
/** Every set's export group name. A repeated name (any letter case, since Windows folders ignore it) gets _2, _3 so no two slots write into the same folder. */
export function groupNames(g: SetGroup): string[] {
  const used = new Set<string>();
  return g.sets.map((s) => {
    const n = slotName(s); let out = n, k = 1;
    while (used.has(out.toLowerCase())) out = `${n}_${++k}`;
    used.add(out.toLowerCase()); return out;
  });
}
/** Add a set after the open one and open it. */
export function addSet(g: SetGroup, s: TextureSet) { g.sets.splice(g.active + 1, 0, s); g.active++; }
/** A second slot with the same size, maps and settings but its own empty layer stack. */
export function blankSlot(from: TextureSet, name: string): TextureSet {
  const s = newSet({ name, w: from.w, h: from.h, bits: from.bits, maps: from.maps.slice(), base: from.base, tile: from.tile, template: from.template });
  s.normalStrength = from.normalStrength; s.texelPerMetre = from.texelPerMetre; s.era = from.era;
  return s;
}
/** A full copy of a slot. Layers get new ids and share pixels until either side paints. */
export function copySlot(s: TextureSet, name: string): TextureSet {
  return { ...forkSet({ ...s, layers: [] }), layers: s.layers.map((L) => forkLayer(L, true)), name, slot: undefined };
}
/** Take a slot out. The last one cannot go. The open slot moves to the one before it. */
export function removeSet(g: SetGroup, i: number): boolean {
  if (g.sets.length < 2 || i < 0 || i >= g.sets.length) return false;
  g.sets.splice(i, 1);
  if (g.active > i || g.active >= g.sets.length) g.active = Math.max(0, g.active - 1);
  return true;
}
