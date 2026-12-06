// TEXTURE tab: import your own PBR map folders (from Painter, ambientCG, Poly Haven, Blender, your own files) and
// brush pictures. Pure logic, no screen: the panel in panels/import.ts reads the files and calls these.
// Only plain image maps are read. Compiled Substance files (.sbsar) and Painter presets (.spsm) are not, on purpose
// (R4, ticket #41: the licence for reading them is unclear).
import { lum } from './composite';
import { MAPS, MapId, TextureSet, Layer, newSet, newLayer, planeOf, nv } from './set';

/** What a picture means. 'gloss' is a roughness map upside down. 'orm' holds three maps in one picture. */
export type Role = 'color' | 'normal' | 'rough' | 'gloss' | 'metal' | 'ao' | 'height' | 'emit' | 'orm';
export interface Img { w: number; h: number; rgba: Float32Array }   // 0..1, RGBA, top row first
export interface Found { file: string; flipGreen: boolean }
export interface ImportGroup { name: string; roles: Partial<Record<Role, Found>>; skipped: string[] }

const SEP = '[_\\-. ]?';
// First match wins, so the longer and more specific names come first.
const RULES: [RegExp, Role, boolean][] = [
  [new RegExp(`(?:occlusion${SEP}roughness${SEP}metal(?:lic|ness)?)$|(?:^|[_\\-. ])(?:orm|arm)$`, 'i'), 'orm', false],
  [new RegExp(`(?:normal|(?:^|[_\\-. ])(?:nor|nrm))${SEP}(?:dx|directx|d3d)$`, 'i'), 'normal', true],
  [new RegExp(`(?:normal|(?:^|[_\\-. ])(?:nor|nrm))${SEP}(?:gl|opengl)$`, 'i'), 'normal', false],
  [/(?:normal(?:map)?|normals)$|(?:^|[_\-. ])(?:norm|nrm|nor)$/i, 'normal', false],
  [new RegExp(`(?:base${SEP}colou?r|albedo|diffuse|colou?r)$|(?:^|[_\\-. ])(?:col|diff|alb)$`, 'i'), 'color', false],
  [/(?:roughness|rough)$|(?:^|[_\-. ])rgh$/i, 'rough', false],
  [/(?:glossiness|gloss|smoothness|smooth)$/i, 'gloss', false],
  [/(?:metallic|metalness|metal)$|(?:^|[_\-. ])(?:met|mtl)$/i, 'metal', false],
  [new RegExp(`(?:ambient${SEP}occlusion|mixed${SEP}ao|occlusion)$|(?:^|[_\\-. ])ao$`, 'i'), 'ao', false],
  [/(?:height|displacement|disp|bump)$|(?:^|[_\-. ])hgt$/i, 'height', false],
  [/(?:emissive|emission|emit|glow)$/i, 'emit', false],
];
const baseOf = (path: string) => path.replace(/^.*[\\/]/, '');
const stem = (name: string) => name.replace(/\.[^.]+$/, '');

/** Which role a file name says it has, and the material name left over. Null when the name tells nothing. */
export function roleOf(path: string): { role: Role; flipGreen: boolean; base: string } | null {
  const s = stem(baseOf(path));
  for (const [re, role, flipGreen] of RULES) {
    const m = re.exec(s);
    if (m) return { role, flipGreen, base: s.slice(0, m.index).replace(/[_\-. ]+$/, '') };
  }
  return null;
}

/** Sort a pile of file paths into materials: one group per folder and name prefix. */
export function groupFiles(paths: string[]): ImportGroup[] {
  const groups = new Map<string, ImportGroup>(), folderOf = (p: string) => (/[\\/]/.test(p) ? p.replace(/[\\/][^\\/]*$/, '') : ''), stray: string[] = [];
  for (const p of paths) {
    if (!/\.(png|jpe?g|bmp|webp|tga|tiff?)$/i.test(p)) continue;
    const r = roleOf(p); if (!r) { stray.push(p); continue; }
    const folder = folderOf(p), key = `${folder}|${r.base.toLowerCase()}`;
    let g = groups.get(key); if (!g) { g = { name: r.base || baseOf(folder) || 'Material', roles: {}, skipped: [] }; groups.set(key, g); }
    const have = g.roles[r.role];
    if (!have || (have.flipGreen && !r.flipGreen)) g.roles[r.role] = { file: p, flipGreen: r.flipGreen };   // OpenGL normal beats DirectX
    else g.skipped.push(baseOf(p));
  }
  // pictures with no map name (previews, thumbnails) are listed as unused on the first material of their folder
  for (const p of stray) { const g = [...groups.entries()].find(([k]) => k.startsWith(`${folderOf(p)}|`)); if (g) g[1].skipped.push(baseOf(p)); }
  return [...groups.values()];
}

// ---------- pixels ----------
/** Smooth resize (bilinear, picture centres). Same size comes back untouched. */
export function resample(img: Img, w: number, h: number): Img {
  if (img.w === w && img.h === h) return img;
  const o = new Float32Array(w * h * 4), kx = img.w / w, ky = img.h / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(img.h - 1, Math.max(0, (y + 0.5) * ky - 0.5)), y0 = Math.floor(fy), y1 = Math.min(img.h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(img.w - 1, Math.max(0, (x + 0.5) * kx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(img.w - 1, x0 + 1), tx = fx - x0;
      for (let c = 0; c < 4; c++) {
        const a = img.rgba[(y0 * img.w + x0) * 4 + c], b = img.rgba[(y0 * img.w + x1) * 4 + c], d = img.rgba[(y1 * img.w + x0) * 4 + c], e = img.rgba[(y1 * img.w + x1) * 4 + c];
        o[(y * w + x) * 4 + c] = (a + (b - a) * tx) * (1 - ty) + (d + (e - d) * tx) * ty;
      }
    }
  }
  return { w, h, rgba: o };
}

/** The size for the set: the Colour picture's, else the biggest one given. */
export function sizeOf(images: Partial<Record<Role, Img>>): { w: number; h: number } {
  const c = images.color ?? Object.values(images).reduce((a, b) => (!a || b.w * b.h > a.w * a.h ? b : a), undefined as Img | undefined);
  return c ? { w: c.w, h: c.h } : { w: 1024, h: 1024 };
}

export interface Built { maps: Partial<Record<MapId, Float32Array>>; notes: string[] }
const scalar = (img: Img, flip = false) => {
  const o = new Float32Array(img.w * img.h * 2);
  for (let i = 0; i < img.w * img.h; i++) { const v = lum(img.rgba[i * 4], img.rgba[i * 4 + 1], img.rgba[i * 4 + 2]); o[i * 2] = flip ? 1 - v : v; o[i * 2 + 1] = img.rgba[i * 4 + 3]; }
  return o;
};

/** Turn the pictures into the float planes a layer holds, all at w x h. Notes say what was changed on the way. */
export function buildMaps(images: Partial<Record<Role, Img>>, flipGreen: boolean, w: number, h: number): Built {
  const maps: Built['maps'] = {}, notes: string[] = [];
  const get = (r: Role) => { const i = images[r]; if (!i) return null; if (i.w !== w || i.h !== h) notes.push(`${r} resized from ${i.w} x ${i.h}`); return resample(i, w, h); };
  const col = get('color'); if (col) maps.color = col.rgba.slice();
  const nrm = get('normal');
  if (nrm) {
    const f = nrm.rgba.slice(); for (let i = 0; i < f.length; i += 4) { if (flipGreen) f[i + 1] = 1 - f[i + 1]; f[i + 3] = 1; }
    maps.normal = f; if (flipGreen) notes.push('normal: green flipped (DirectX to OpenGL)');
  }
  const rough = get('rough'), gloss = get('gloss'), metal = get('metal'), ao = get('ao'), hgt = get('height'), emi = get('emit'), orm = get('orm');
  if (orm) {
    const n = w * h, a = new Float32Array(n * 2), r = new Float32Array(n * 2), m = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { a[i * 2] = orm.rgba[i * 4]; r[i * 2] = orm.rgba[i * 4 + 1]; m[i * 2] = orm.rgba[i * 4 + 2]; a[i * 2 + 1] = r[i * 2 + 1] = m[i * 2 + 1] = 1; }
    maps.ao = a; maps.rough = r; maps.metal = m; notes.push('packed map split: red is occlusion, green roughness, blue metal');
  }
  if (rough) maps.rough = scalar(rough);
  else if (gloss) { maps.rough = scalar(gloss, true); notes.push('glossiness turned into roughness (inverted)'); }
  if (metal) maps.metal = scalar(metal);
  if (ao) maps.ao = scalar(ao);
  if (hgt) maps.height = scalar(hgt);
  if (emi) maps.emit = emi.rgba.slice();
  return { maps, notes };
}

/** Switch on the maps in the set (kept in MAPS order) and add one layer holding them. Returns the layer. */
export function addImportedLayer(s: TextureSet, name: string, built: Built): Layer {
  const want = Object.keys(built.maps) as MapId[];
  s.maps = MAPS.map((m) => m.id).filter((id) => s.maps.includes(id) || want.includes(id));
  const L = newLayer(s, name);
  for (const m of want) planeOf(s, L, m).fromFloat(built.maps[m]!);
  L.ver = nv();
  s.layers.push(L);
  return L;
}

/** A new tiling set at the pictures' own size, holding the imported material as its one layer. */
export function importedSet(name: string, images: Partial<Record<Role, Img>>, flipGreen: boolean): { set: TextureSet; notes: string[] } {
  const { w, h } = sizeOf(images), built = buildMaps(images, flipGreen, w, h);
  const s = newSet({ name, w, h, bits: 8, maps: ['color'], tile: 'both' });
  s.layers = [];
  addImportedLayer(s, name, built);
  return { set: s, notes: built.notes };
}

// ---------- brush pictures ----------
export const TIP_SIZE = 128;
/**
 * A brush tip (128 x 128, 1 = paint) from a picture. See-through pictures use their alpha. Opaque pictures use their
 * brightness, flipped when the picture is mostly light (dark marks on white paper, the usual brush sheet).
 * The picture is fitted inside the square, centred, keeping its shape.
 */
export function tipFromImage(img: Img): Float32Array {
  const n = img.w * img.h; let aMin = 1, sum = 0;
  for (let i = 0; i < n; i++) { aMin = Math.min(aMin, img.rgba[i * 4 + 3]); sum += lum(img.rgba[i * 4], img.rgba[i * 4 + 1], img.rgba[i * 4 + 2]); }
  const useAlpha = aMin < 0.98, invert = !useAlpha && sum / n > 0.5;
  const red = new Float32Array(n * 4);   // the tip value goes in the red channel so resample() can shrink it
  for (let i = 0; i < n; i++) {
    const a = img.rgba[i * 4 + 3], l = lum(img.rgba[i * 4], img.rgba[i * 4 + 1], img.rgba[i * 4 + 2]);
    red[i * 4] = useAlpha ? a : Math.min(1, Math.max(0, invert ? 1 - l : l)) * a;
  }
  const k = Math.min(TIP_SIZE / img.w, TIP_SIZE / img.h), ow = Math.max(1, Math.round(img.w * k)), oh = Math.max(1, Math.round(img.h * k));
  const fit = resample({ w: img.w, h: img.h, rgba: red }, ow, oh), out = new Float32Array(TIP_SIZE * TIP_SIZE);
  const x0 = Math.floor((TIP_SIZE - ow) / 2), y0 = Math.floor((TIP_SIZE - oh) / 2);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) out[(y0 + y) * TIP_SIZE + x0 + x] = fit.rgba[(y * ow + x) * 4];
  return out;
}

/** A tip as text (one byte a pixel, base64) so a brush file can carry it. */
export function tipToText(a: Float32Array): string {
  const b = Uint8Array.from(a, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
  let s = ''; for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode(...b.subarray(i, i + 4096));
  return btoa(s);
}
/** The tip back from text, or null when it is not a 128 x 128 tip. */
export function tipFromText(t: unknown): Float32Array | null {
  if (typeof t !== 'string') return null;
  try { const s = atob(t); if (s.length !== TIP_SIZE * TIP_SIZE) return null; return Float32Array.from(s, (c) => c.charCodeAt(0) / 255); } catch { return null; }
}
