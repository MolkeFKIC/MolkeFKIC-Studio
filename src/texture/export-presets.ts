// TEXTURE tab: export types, sizes and file formats (ticket T12).
// Three kinds. "unity" is the frozen export (export.ts, exportFiles) and is returned untouched. "pbr" and "nonpbr" are
// new: they pick a preset, a size (64 to 8192), a file type (PNG, TGA, EXR) and 8 or 16 bits for height and normal maps.
// File names keep the Unity pattern MolkeFKIC_Textures/<Name>/<Name>_<Map>.<ext>. JPEG is not offered on purpose.
import { writeExr } from '../chain/exr';
import { ExportOpts, OutMap, PresetId, PRESETS, EXPORT_DEFAULT, exportFiles, packSet, png, safeName } from './export';
import type { TextureSet } from './set';

export type Kind = 'pbr' | 'nonpbr' | 'unity';
export type Format = 'png' | 'tga' | 'exr';
export const KINDS: { id: Kind; name: string; help: string }[] = [
  { id: 'pbr', name: 'PBR', help: 'Physically based maps: colour, normal, occlusion, roughness, metal, height.' },
  { id: 'nonpbr', name: 'Non-PBR', help: 'Older and hand-painted looks: diffuse, bump, normal and specular. Light is painted in.' },
  { id: 'unity', name: 'Export for Unity', help: 'The Unity export, the same files as always: PNG at the set size, with the importer scripts.' },
];
export const FORMATS: { id: Format; name: string; help: string }[] = [
  { id: 'png', name: 'PNG', help: '8 or 16 bit, lossless. Opens everywhere.' },
  { id: 'tga', name: 'TGA', help: '8 bit only, uncompressed. TGA has no 16-bit mode, so 16-bit requests are written as 8-bit.' },
  { id: 'exr', name: 'EXR', help: 'Half float (16 bit), linear light. Colour maps are converted from sRGB to linear. Alpha is not written.' },
];
/** 8192 is a setting: it asks for about 1 GB of memory per map (R3, #40). 64 is for Painted pixel art only. */
export const SIZES = [64, 128, 256, 512, 1024, 2048, 4096, 8192];
export const BIG_SIZE = 8192, PIXEL_ART_SIZE = 64;

type Look = 'diffuse' | 'bump' | 'classic';
/** A saved preset id from an older build may no longer exist: fall back to the default. */
export const knownPreset = (id: string): PresetId => (PRESETS.some((p) => p.id === id) ? id as PresetId : EXPORT_DEFAULT.preset);
export interface ExportLook { id: string; kind: Kind; name: string; help: string; pack: PresetId; directX?: boolean; np?: Look; pixelArt?: boolean }
export const LOOKS: ExportLook[] = [
  { id: 'unreal', kind: 'pbr', name: 'Unreal Engine', pack: 'master', directX: true, help: 'BaseColor, Normal (DirectX), ORM (R occlusion, G roughness, B metal), Height, Emission.' },
  { id: 'gltf', kind: 'pbr', name: 'Blender / glTF / Godot', pack: 'gltf', help: 'BaseColor, Normal (OpenGL), ORM, Emission.' },
  { id: 'separate', kind: 'pbr', name: 'Every map on its own', pack: 'separate', help: 'BaseColor, Normal and one greyscale file each for AO, Roughness, Metallic and Height.' },
  { id: 'diffuse', kind: 'nonpbr', name: 'Diffuse only (hand-painted)', pack: 'painted', pixelArt: true, np: 'diffuse', help: 'Just the colour (and Emission). The only look that offers 64 px, for pixel art.' },
  { id: 'bump', kind: 'nonpbr', name: 'Diffuse and bump', pack: 'separate', np: 'bump', help: 'Colour and a greyscale Height used as a bump map, plus Emission.' },
  { id: 'classic', kind: 'nonpbr', name: 'Diffuse, normal, specular', pack: 'separate', np: 'classic', help: 'Colour, Normal and Specular (1 minus roughness), for older engines. Emission if any.' },
];
export const lookOf = (id: string | undefined, kind: Kind) => LOOKS.find((l) => l.kind === kind && l.id === id) ?? LOOKS.find((l) => l.kind === kind)!;

/** The sizes a look may use: 64 only for pixel art. */
export const sizesFor = (kind: Kind, look: string | undefined) => kind === 'unity' ? [] : SIZES.filter((n) => n !== PIXEL_ART_SIZE || lookOf(look, kind).pixelArt);

export interface Plan { kind: Kind; look: ExportLook | null; format: Format; w: number; h: number; warnings: string[] }
/** What an export will do with these options, before it does it (the panel shows the warnings). */
export function planExport(s: TextureSet, o: ExportOpts): Plan {
  const kind = o.kind ?? 'unity', warnings: string[] = [];
  if (kind === 'unity') return { kind, look: null, format: 'png', w: s.w, h: s.h, warnings };
  const look = lookOf(o.look, kind), format = o.format ?? 'png';
  let size = o.size || Math.max(s.w, s.h);
  const allowed = sizesFor(kind, look.id);
  if (o.size && !allowed.includes(size)) { size = Math.max(allowed[0], ...allowed.filter((n) => n <= size)); warnings.push(`${look.name} cannot use ${o.size} px. Using ${size}.`); }
  const k = size / Math.max(s.w, s.h), w = Math.max(1, Math.round(s.w * k)), h = Math.max(1, Math.round(s.h * k));
  if (size > BIG_SIZE / 2) warnings.push(`${size} px needs about ${Math.round(size * size * 16 / 2 ** 20)} MB of memory for every map while it writes.`);
  if (w > s.w) warnings.push(`The set is ${s.w} x ${s.h}. Making ${w} x ${h} stretches it and adds no detail.`);
  if (format === 'tga' && (['height', 'normal', 'color'] as const).some((k) => wantBits(k, o, s.bits) === 16)) warnings.push('TGA has no 16-bit mode. Those maps are written as 8-bit.');
  if (format === 'exr' && o.edge === 'alpha') warnings.push('EXR does not carry alpha. The see-through channel is left out.');
  return { kind, look, format, w, h, warnings };
}

// ---------- resizing (export only, the set never changes) ----------
/** Smooth: box average going down, bilinear going up. Point: nearest pixel (pixel art). */
export function resizePx(px: Float32Array, ch: number, w: number, h: number, nw: number, nh: number, smooth: boolean): Float32Array {
  if (w === nw && h === nh) return px;
  const out = new Float32Array(nw * nh * ch);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
    const o = (y * nw + x) * ch;
    if (!smooth) { const sx = Math.min(w - 1, Math.floor((x + 0.5) * w / nw)), sy = Math.min(h - 1, Math.floor((y + 0.5) * h / nh)); for (let k = 0; k < ch; k++) out[o + k] = px[(sy * w + sx) * ch + k]; continue; }
    if (nw < w || nh < h) { // box average over the source pixels this one covers
      const x0 = Math.floor(x * w / nw), x1 = Math.max(x0 + 1, Math.ceil((x + 1) * w / nw)), y0 = Math.floor(y * h / nh), y1 = Math.max(y0 + 1, Math.ceil((y + 1) * h / nh));
      for (let k = 0; k < ch; k++) { let a = 0; for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) a += px[(yy * w + xx) * ch + k]; out[o + k] = a / ((x1 - x0) * (y1 - y0)); }
      continue;
    }
    const fx = (x + 0.5) * w / nw - 0.5, fy = (y + 0.5) * h / nh - 0.5, x0 = Math.max(0, Math.floor(fx)), y0 = Math.max(0, Math.floor(fy));
    const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), ax = Math.min(1, Math.max(0, fx - x0)), ay = Math.min(1, Math.max(0, fy - y0));
    for (let k = 0; k < ch; k++) {
      const a = px[(y0 * w + x0) * ch + k] * (1 - ax) + px[(y0 * w + x1) * ch + k] * ax, b = px[(y1 * w + x0) * ch + k] * (1 - ax) + px[(y1 * w + x1) * ch + k] * ax;
      out[o + k] = a * (1 - ay) + b * ay;
    }
  }
  return out;
}
/** Resize with alpha: colour is weighted by alpha first, so hidden colour under see-through pixels never bleeds in. */
export function resizeAlpha(px: Float32Array, ch: number, w: number, h: number, nw: number, nh: number, smooth: boolean): Float32Array {
  if (ch !== 4 || (w === nw && h === nh)) return resizePx(px, ch, w, h, nw, nh, smooth);
  const p = px.slice(); for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) p[i * 4 + k] *= p[i * 4 + 3];
  const o = resizePx(p, 4, w, h, nw, nh, smooth);
  for (let i = 0; i < nw * nh; i++) { const a = o[i * 4 + 3]; if (a > 1e-6) for (let k = 0; k < 3; k++) o[i * 4 + k] /= a; }
  return o;
}
/** Averaging shortens normals. Put each one back to length 1. */
function renormalise(px: Float32Array) {
  for (let i = 0; i < px.length; i += 3) {
    const x = px[i] * 2 - 1, y = px[i + 1] * 2 - 1, z = px[i + 2] * 2 - 1, l = Math.hypot(x, y, z) || 1;
    px[i] = x / l * 0.5 + 0.5; px[i + 1] = y / l * 0.5 + 0.5; px[i + 2] = z / l * 0.5 + 0.5;
  }
}

// ---------- writers ----------
/** Uncompressed 8-bit TGA, top-left origin. 1 channel is greyscale, 3 is BGR, 4 is BGRA. */
export function tga(w: number, h: number, ch: 1 | 3 | 4, px: Float32Array): Uint8Array {
  const out = new Uint8Array(18 + w * h * ch), q = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  out[2] = ch === 1 ? 3 : 2; out[12] = w & 255; out[13] = w >> 8; out[14] = h & 255; out[15] = h >> 8; out[16] = ch * 8; out[17] = 0x20 | (ch === 4 ? 8 : 0);
  for (let i = 0; i < w * h; i++) {
    const o = 18 + i * ch;
    if (ch === 1) out[o] = q(px[i]); else { out[o] = q(px[i * ch + 2]); out[o + 1] = q(px[i * ch + 1]); out[o + 2] = q(px[i * ch]); if (ch === 4) out[o + 3] = q(px[i * ch + 3]); }
  }
  return out;
}
const toLinear = (v: number) => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
async function exr(m: OutMap, w: number, h: number): Promise<Uint8Array> {
  const n = w * h, r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n), c = m.ch, f = m.srgb ? toLinear : (v: number) => v;
  for (let i = 0; i < n; i++) {
    if (c === 1) r[i] = g[i] = b[i] = m.data[i];
    else { r[i] = f(m.data[i * c]); g[i] = f(m.data[i * c + 1]); b[i] = f(m.data[i * c + 2]); }
  }
  return writeExr({ width: w, height: h, r, g, b, source: '', hdr: true });
}

/** The bit depth asked for a map kind, before the file type limits it. */
const wantBits = (kind: string, o: ExportOpts, setBits: 8 | 16): 8 | 16 => kind === 'height' ? (o.heightBits ?? 16) : kind === 'normal' ? (o.normalBits ?? 8) : o.bits === 'auto' ? setBits : o.bits;
/** The maps of a non-PBR look, from the "every map" packing. */
function nonPbr(maps: OutMap[], np: Look, n: number): OutMap[] {
  const by = (s: string) => maps.find((m) => m.suffix === s), keep = (...s: string[]) => maps.filter((m) => s.includes(m.suffix));
  if (np === 'diffuse') return keep('BaseColor', 'Emission');
  if (np === 'bump') return keep('BaseColor', 'Height', 'Emission');
  const ro = by('Roughness'), out = keep('BaseColor', 'Normal');
  if (ro) { const d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = 1 - ro.data[i]; out.push({ suffix: 'Specular', kind: 'specular', ch: 1, bits: ro.bits, srgb: false, alpha: false, data: d, note: 'specular, 1 minus roughness' }); }
  return out.concat(keep('Emission'));
}

/** Every file of an export, whatever the kind. The Unity kind is exportFiles, byte for byte. */
export async function exportAny(s: TextureSet, o: ExportOpts): Promise<{ name: string; data: Uint8Array }[]> {
  if ((o.kind ?? 'unity') === 'unity') return exportFiles(s, o);
  const plan = planExport(s, o), look = plan.look!, fmt = plan.format;
  const directX = look.directX ?? o.directX, maps = packSet(s, { ...o, preset: look.pack, directX, bits: 'auto' });
  const chosen = look.np ? nonPbr(maps, look.np, s.w * s.h) : maps;
  const base = safeName(o.name), root = `MolkeFKIC_Textures/${base}`, files: { name: string; data: Uint8Array }[] = [], listed: object[] = [];
  const smooth = o.smooth ?? !look.pixelArt, enc = new TextEncoder();
  for (const m of chosen) {
    let bits = wantBits(m.kind, o, m.bits), ch = m.ch, data = m.data;
    if (fmt === 'tga') bits = 8;
    if (fmt === 'exr') { bits = 16; ch = m.ch === 1 ? 1 : 3; if (m.ch === 4) { const d = new Float32Array(s.w * s.h * 3); for (let i = 0; i < s.w * s.h; i++) for (let k = 0; k < 3; k++) d[i * 3 + k] = m.data[i * 4 + k]; data = d; } }
    data = resizeAlpha(data, ch, s.w, s.h, plan.w, plan.h, smooth);
    if (data !== m.data && m.kind === 'normal') renormalise(data);
    const c = ch as 1 | 3 | 4, file = `${base}_${m.suffix}.${fmt}`;
    const bytes = fmt === 'png' ? png(plan.w, plan.h, c, bits, data) : fmt === 'tga' ? tga(plan.w, plan.h, c, data) : await exr({ ...m, ch: c, data }, plan.w, plan.h);
    files.push({ name: `${root}/${file}`, data: bytes });
    listed.push({ file, kind: m.kind, srgb: m.srgb, bits, channels: m.note });
  }
  const manifest = { tool: 'MolkeFKIC Studio TEXTURE', version: 1, name: base, kind: plan.kind, look: look.id, format: fmt, width: plan.w, height: plan.h, normal: directX ? 'DirectX' : 'OpenGL', warnings: plan.warnings, files: listed };
  files.push({ name: `${root}/${base}_export.json`, data: enc.encode(JSON.stringify(manifest, null, 2)) });
  return files;
}
