// TEXTURE tab: export. One texture set becomes the files a game or Blender wants: packed the way the target reads them,
// with the edges filled (dilation, no alpha) or alpha kept (decals), named Set_Map.png, 8 or 16 bits, plus a
// texset.json that says what every file is, a Unity importer that sets the import settings and builds the material, and
// a Blender add-on that builds the same material there. Export never changes the set itself.
import { trimJson, atlasJson } from './trim';
import { psdFiles } from './psd';
import { eraById, applyEra } from './era';
import { zlibSync } from 'three/examples/jsm/libs/fflate.module.js';
import { TextureSet, MapId } from './set';
import { flatten } from './composite';
import { finalNormal } from './maps';
import { UNITY_CS, BLENDER_PY } from './scripts';
import type { Kind, Format } from './export-presets';

export type PresetId = 'master' | 'urp' | 'gltf' | 'hdrp' | 'painted' | 'separate';
export const PRESETS: { id: PresetId; name: string; help: string }[] = [
  { id: 'master', name: 'Master material (M_Master)', help: 'BaseColor, Normal (OpenGL), ORM (R occlusion, G roughness, B metal), Height, Emission: what the game\'s master material reads.' },
  { id: 'urp', name: 'Unity URP Lit', help: 'BaseColor, Normal, MetallicSmoothness (R metal, G occlusion, A smoothness), Height, Emission: the stock URP Lit shader.' },
  { id: 'gltf', name: 'Blender / glTF', help: 'BaseColor, Normal, ORM (R occlusion, G roughness, B metal), Emission. The Blender add-on builds the material.' },
  { id: 'hdrp', name: 'Unity HDRP', help: 'BaseColor, Normal, MaskMap (R metal, G occlusion, B detail mask, A smoothness).' },
  { id: 'painted', name: 'Hand-painted (colour only)', help: 'Just the BaseColor (and Emission if you have one). Light and shadow are painted in.' },
  { id: 'separate', name: 'Every map on its own', help: 'One greyscale file per map, nothing packed.' },
];
export type Edge = 'dilate' | 'alpha' | 'none';
export interface ExportOpts {
  preset: PresetId; edge: Edge; pad: number;          // pad 0 = fill all the empty space
  bits: 8 | 16 | 'auto';                               // auto: 16 for Height, the set's own depth for the rest
  directX: boolean;                                    // flip green for DirectX tools
  filter: 'point' | 'bilinear' | 'trilinear'; mipmaps: boolean; compress: boolean;
  scripts: boolean;                                    // add texset.json, the Unity importer and the Blender add-on
  psd?: boolean;                                       // also layered Photoshop files (in Photoshop~, which Unity skips)
  name: string;
  // New export types (T12, src/texture/export-presets.ts). Left out, the export is the frozen Unity export.
  kind?: Kind; look?: string;    // look = the preset id inside that kind
  format?: Format; size?: number;       // size 0 or left out = the set's own size
  heightBits?: 8 | 16; normalBits?: 8 | 16; smooth?: boolean;
  keep?: Uint8Array | null;                            // pixels that belong to the model (UV islands); else from alpha
}
export const EXPORT_DEFAULT: Omit<ExportOpts, 'name'> = { preset: 'master', edge: 'dilate', pad: 0, bits: 'auto', directX: false, filter: 'bilinear', mipmaps: true, compress: true, scripts: true, psd: false };

// ---------- PNG writer (8 or 16 bits, grey / grey+alpha / RGB / RGBA) ----------
const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (d: Uint8Array, s = 0, e = d.length) => { let c = 0xffffffff; for (let i = s; i < e; i++) c = crcT[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function png(w: number, h: number, ch: 1 | 2 | 3 | 4, bits: 8 | 16, px: Float32Array, srgbEncode = false): Uint8Array {
  const bpc = bits / 8, row = 1 + w * ch * bpc, raw = new Uint8Array(row * h), max = bits === 8 ? 255 : 65535;
  const enc = (v: number) => srgbEncode ? (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) : v;
  for (let y = 0; y < h; y++) {
    raw[y * row] = 0;
    for (let x = 0; x < w; x++) for (let k = 0; k < ch; k++) {
      const v = Math.round(Math.min(1, Math.max(0, k < 3 && ch >= 3 ? enc(px[(y * w + x) * ch + k]) : px[(y * w + x) * ch + k])) * max), o = y * row + 1 + (x * ch + k) * bpc;
      if (bpc === 1) raw[o] = v; else { raw[o] = v >> 8; raw[o + 1] = v & 255; }
    }
  }
  const idat = zlibSync(raw, { level: 6 });
  const type = ch === 1 ? 0 : ch === 2 ? 4 : ch === 3 ? 2 : 6;
  const chunks: Uint8Array[] = [];
  const chunk = (name: string, data: Uint8Array) => {
    const b = new Uint8Array(12 + data.length), dv = new DataView(b.buffer);
    dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) b[4 + i] = name.charCodeAt(i); b.set(data, 8);
    dv.setUint32(8 + data.length, crc(b, 4, 8 + data.length)); chunks.push(b);
  };
  const ih = new Uint8Array(13), dv = new DataView(ih.buffer); dv.setUint32(0, w); dv.setUint32(4, h); ih[8] = bits; ih[9] = type;
  chunk('IHDR', ih); chunk('IDAT', idat); chunk('IEND', new Uint8Array(0));
  const sig = [137, 80, 78, 71, 13, 10, 26, 10], tot = 8 + chunks.reduce((a, c) => a + c.length, 0), out = new Uint8Array(tot);
  out.set(sig); let o = 8; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

// ---------- dilation ----------
/** For every pixel, the kept pixel nearest to it (within `pad` px; 0 = no limit), by an 8-way flood from the kept ones.
 *  Kept pixels point at themselves; pixels too far away get -1. */
export function nearestKept(keep: Uint8Array, w: number, h: number, pad: number): Int32Array {
  const near = new Int32Array(w * h).fill(-1), dist = new Float32Array(w * h).fill(Infinity);
  let q: number[] = [];
  for (let i = 0; i < w * h; i++) if (keep[i]) { near[i] = i; dist[i] = 0; q.push(i); }
  const lim = pad > 0 ? pad : Infinity;
  while (q.length) {
    const nq: number[] = [];
    for (const i of q) {
      const x = i % w, y = (i - x) / w, src = near[i], sx = src % w, sy = (src - sx) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx, d = Math.hypot(nx - sx, ny - sy);
        if (d < dist[j] && d <= lim) { if (dist[j] === Infinity) nq.push(j); dist[j] = d; near[j] = src; }
      }
    }
    q = nq;
  }
  return near;
}
/** Fill the empty pixels of a w*h*ch picture from their nearest kept pixel. */
export function dilate(px: Float32Array, ch: number, near: Int32Array, keepAlpha: boolean) {
  for (let i = 0; i < near.length; i++) {
    const s = near[i]; if (s === i || s < 0) continue;
    for (let k = 0; k < ch; k++) { if (keepAlpha && k === ch - 1) continue; px[i * ch + k] = px[s * ch + k]; }
  }
}

// ---------- packing ----------
export interface OutMap { suffix: string; kind: string; ch: 1 | 2 | 3 | 4; bits: 8 | 16; srgb: boolean; alpha: boolean; data: Float32Array; note: string }
const grey = (f: Float32Array) => { const o = new Float32Array(f.length / 4); for (let i = 0; i < o.length; i++) o[i] = f[i * 4]; return o; };

/** Everything an export writes, before it becomes files (also used by the light box and the tests). */
export function packSet(s: TextureSet, o: ExportOpts): OutMap[] {
  const has = (m: MapId) => s.maps.includes(m);
  const F: Partial<Record<MapId, Float32Array>> = {};
  const get = (m: MapId) => (F[m] ??= flatten(s, m));
  const n = s.w * s.h, out: OutMap[] = [];
  const b = (m: string): 8 | 16 => o.bits === 'auto' ? (m === 'height' ? 16 : s.bits) : o.bits;
  const keepAlpha = o.edge === 'alpha';
  // the colour
  const era = eraById(s.era), eraOut = era ? applyEra(get('color'), s.w, s.h, era) : null;
  const col = eraOut ? eraOut.rgba : get('color');
  const alphaUsed = keepAlpha && (() => { for (let i = 3; i < col.length; i += 4) if (col[i] < 0.999) return true; return false; })();
  if (alphaUsed) out.push({ suffix: 'BaseColor', kind: 'color', ch: 4, bits: b('color'), srgb: true, alpha: true, data: col.slice(), note: 'RGB colour, A see-through' });
  else { const d = new Float32Array(n * 3); for (let i = 0; i < n; i++) { d[i * 3] = col[i * 4]; d[i * 3 + 1] = col[i * 4 + 1]; d[i * 3 + 2] = col[i * 4 + 2]; } out.push({ suffix: 'BaseColor', kind: 'color', ch: 3, bits: b('color'), srgb: true, alpha: false, data: d, note: 'RGB colour' }); }
  const pbr = o.preset !== 'painted';
  if (pbr) {
    const nm = finalNormal(s, { height: has('height') ? get('height') : undefined, normal: has('normal') ? get('normal') : undefined });
    if (nm) { const d = new Float32Array(n * 3); for (let i = 0; i < n; i++) { d[i * 3] = nm[i * 4]; d[i * 3 + 1] = o.directX ? 1 - nm[i * 4 + 1] : nm[i * 4 + 1]; d[i * 3 + 2] = nm[i * 4 + 2]; }
      out.push({ suffix: 'Normal', kind: 'normal', ch: 3, bits: b('normal'), srgb: false, alpha: false, data: d, note: o.directX ? 'tangent normal, DirectX (green down)' : 'tangent normal, OpenGL (green up)' }); }
    const ao = has('ao') ? grey(get('ao')) : null, ro = has('rough') ? grey(get('rough')) : null, me = has('metal') ? grey(get('metal')) : null;
    const v = (a: Float32Array | null, i: number, d: number) => a ? a[i] : d;
    const anyMat = ao || ro || me;
    if (anyMat && (o.preset === 'master' || o.preset === 'gltf')) {
      const d = new Float32Array(n * 3); for (let i = 0; i < n; i++) { d[i * 3] = v(ao, i, 1); d[i * 3 + 1] = v(ro, i, s.base.rough![0]); d[i * 3 + 2] = v(me, i, s.base.metal![0]); }
      out.push({ suffix: 'ORM', kind: 'orm', ch: 3, bits: b('orm'), srgb: false, alpha: false, data: d, note: 'R occlusion, G roughness, B metal' });
    } else if (anyMat && o.preset === 'urp') {
      const d = new Float32Array(n * 4); for (let i = 0; i < n; i++) { d[i * 4] = v(me, i, s.base.metal![0]); d[i * 4 + 1] = v(ao, i, 1); d[i * 4 + 2] = 0; d[i * 4 + 3] = 1 - v(ro, i, s.base.rough![0]); }
      out.push({ suffix: 'MetallicSmoothness', kind: 'metalsmooth', ch: 4, bits: b('ms'), srgb: false, alpha: true, data: d, note: 'R metal, G occlusion, A smoothness (1 - roughness)' });
    } else if (anyMat && o.preset === 'hdrp') {
      const d = new Float32Array(n * 4); for (let i = 0; i < n; i++) { d[i * 4] = v(me, i, s.base.metal![0]); d[i * 4 + 1] = v(ao, i, 1); d[i * 4 + 2] = 1; d[i * 4 + 3] = 1 - v(ro, i, s.base.rough![0]); }
      out.push({ suffix: 'MaskMap', kind: 'mask', ch: 4, bits: b('mask'), srgb: false, alpha: true, data: d, note: 'R metal, G occlusion, B detail mask, A smoothness' });
    } else if (anyMat && o.preset === 'separate') {
      if (ao) out.push({ suffix: 'AO', kind: 'ao', ch: 1, bits: b('ao'), srgb: false, alpha: false, data: ao, note: 'occlusion' });
      if (ro) out.push({ suffix: 'Roughness', kind: 'rough', ch: 1, bits: b('rough'), srgb: false, alpha: false, data: ro, note: 'roughness' });
      if (me) out.push({ suffix: 'Metallic', kind: 'metal', ch: 1, bits: b('metal'), srgb: false, alpha: false, data: me, note: 'metal' });
    }
    if (has('height') && o.preset !== 'gltf' && o.preset !== 'hdrp') out.push({ suffix: 'Height', kind: 'height', ch: 1, bits: b('height'), srgb: false, alpha: false, data: grey(get('height')), note: 'height, 50 % grey flat' });
  }
  if (eraOut?.glow && !has('emit')) { const e = eraOut.glow, d = new Float32Array(n * 3); for (let i = 0; i < n; i++) { d[i * 3] = e[i * 4]; d[i * 3 + 1] = e[i * 4 + 1]; d[i * 3 + 2] = e[i * 4 + 2]; }
    out.push({ suffix: 'Emission', kind: 'emit', ch: 3, bits: 8, srgb: true, alpha: false, data: d, note: 'fullbright palette colours (glow in the dark)' }); }
  if (has('emit')) { const e = get('emit'), d = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const a = e[i * 4 + 3]; d[i * 3] = e[i * 4] * a; d[i * 3 + 1] = e[i * 4 + 1] * a; d[i * 3 + 2] = e[i * 4 + 2] * a; }
    out.push({ suffix: 'Emission', kind: 'emit', ch: 3, bits: b('emit'), srgb: true, alpha: false, data: d, note: 'glow colour' }); }
  // edges
  if (o.edge !== 'none') {
    let keep = o.keep ?? null;
    if (!keep) { keep = new Uint8Array(n); let any = false; for (let i = 0; i < n; i++) if (col[i * 4 + 3] > 0.5 / 255) { keep[i] = 1; any = true; } if (!any) keep = null; }
    if (keep) {
      const near = nearestKept(keep, s.w, s.h, o.pad);
      for (const m of out) dilate(m.data, m.ch, near, m.alpha && m.kind === 'color');
      if (o.edge === 'dilate' && o.pad > 0) { // beyond the padding: the average colour, never black
        for (const m of out) { const avg = new Array(m.ch).fill(0); let c = 0; for (let i = 0; i < n; i++) if (keep[i]) { for (let k = 0; k < m.ch; k++) avg[k] += m.data[i * m.ch + k]; c++; }
          if (c) for (let i = 0; i < n; i++) if (near[i] < 0) for (let k = 0; k < m.ch; k++) m.data[i * m.ch + k] = avg[k] / c; }
      }
    }
  }
  return out;
}

export const safeName = (s: string) => (s.replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('_') || 'Texture').replace(/^(\d)/, 'T_$1');

/** All the files of an export (for a zip or a folder). */
export function exportFiles(s: TextureSet, o: ExportOpts): { name: string; data: Uint8Array }[] {
  const base = safeName(o.name), maps = packSet(s, o), files: { name: string; data: Uint8Array }[] = [];
  const root = 'MolkeFKIC_Textures';
  for (const m of maps) files.push({ name: `${root}/${base}/${base}_${m.suffix}.png`, data: png(s.w, s.h, m.ch, m.bits, m.data) });
  if (s.trims?.length) files.push({ name: `${root}/${base}/${base}.trim.json`, data: new TextEncoder().encode(trimJson(s, base)) });
  if (s.atlas?.length) files.push({ name: `${root}/${base}/${base}.atlas.json`, data: new TextEncoder().encode(atlasJson(s, base)) });
  if (o.psd) files.push(...psdFiles(s, `${root}/${base}/Photoshop~`, base)); // a folder ending in ~ is never imported by Unity
  if (o.scripts) {
    const manifest = {
      tool: 'MolkeFKIC Studio TEXTURE', version: 1, name: base, width: s.w, height: s.h, preset: o.preset, tiles: s.tile !== 'none',
      filter: o.filter, mipmaps: o.mipmaps, compress: o.compress, normal: o.directX ? 'DirectX' : 'OpenGL', alpha: o.edge === 'alpha',
      files: maps.map((m) => ({ file: `${base}_${m.suffix}.png`, kind: m.kind, srgb: m.srgb, alpha: m.alpha, bits: m.bits, channels: m.note })),
    };
    const enc = new TextEncoder();
    files.push({ name: `${root}/${base}/texset.json`, data: enc.encode(JSON.stringify(manifest, null, 2)) });
    files.push({ name: `${root}/Editor/MolkeFKICTextureImporter.cs`, data: enc.encode(UNITY_CS) });
    files.push({ name: `${root}/Blender/molkefkic_texture_sets.py`, data: enc.encode(BLENDER_PY) });
  }
  return files;
}
