// TEXTURE tab: era looks (Stage 5). Lock a texture set to how a 1990s console or engine stored textures: its colour
// depth, its palette size, its dither, its texture memory. The research and sources are in docs/texture/texture-tab.md
// (from /mnt/project-files/texture-sheets/research-notes.md). Where a real palette is a game's own data (Quake, Doom)
// we do not copy it: the "-style" palettes are stand-ins built the same way (16 ramps of 16; Quake's last 32 glow).
import { bayerAt } from './noise';

export interface Era {
  id: string; name: string; help: string;
  colours: number;                    // palette size (0 = direct colour)
  bits: [number, number, number];     // bits per channel the hardware kept
  dither: 'none' | 'bayer4' | 'bayer2';
  fixed?: 'quake' | 'doom';
  maxSize: number;                    // biggest texture the era used comfortably
  memory: (w: number, h: number) => { bytes: number; limit: number; what: string };
  glow?: number;                      // fixed palettes: entries from here on are fullbright (emission)
}
const kb = (n: number) => n * 1024;
export const ERAS: Era[] = [
  { id: 'ps1-4', name: 'Retro 32-bit Disc Console: 4-bit (16 colours)', help: '16 colours per texture from 15-bit colour, a CLUT of 32 bytes, nearest filter. 128 x 128 is the usual size, 256 x 256 the most (one texture page).', colours: 16, bits: [5, 5, 5], dither: 'none', maxSize: 256,
    memory: (w, h) => ({ bytes: w * h / 2 + 32, limit: kb(1024) - 2 * 320 * 240 * 2, what: 'of the VRAM left after two 320 x 240 screens' }) },
  { id: 'ps1-8', name: 'Retro 32-bit Disc Console: 8-bit (256 colours)', help: '256 colours from 15-bit colour, 512-byte CLUT.', colours: 256, bits: [5, 5, 5], dither: 'none', maxSize: 256,
    memory: (w, h) => ({ bytes: w * h + 512, limit: kb(1024) - 2 * 320 * 240 * 2, what: 'of the VRAM left after two 320 x 240 screens' }) },
  { id: 'n64-16', name: 'Retro 64-bit Cartridge Console: 16-bit', help: 'RGBA 5551, bilinear (3-point) filter. TMEM is 4 KB: 32 x 32 at 16-bit (2 KB) with room for mipmaps.', colours: 0, bits: [5, 5, 5], dither: 'bayer2', maxSize: 64,
    memory: (w, h) => ({ bytes: w * h * 2, limit: kb(4), what: 'of TMEM (4 KB)' }) },
  { id: 'n64-4', name: 'Retro 64-bit Cartridge Console: 4-bit (16 colours)', help: 'CI4: 16 colours, 64 x 64 fits TMEM.', colours: 16, bits: [5, 5, 5], dither: 'none', maxSize: 64,
    memory: (w, h) => ({ bytes: w * h / 2, limit: kb(2), what: 'of TMEM (half of 4 KB: the other half holds the palette)' }) },
  { id: 'quake', name: '90s 3D shooter A (shared 256-colour palette)', help: 'One shared palette of 16 ramps x 16; the last 32 colours glow in the dark (exported as Emission). Sizes in steps of 16, 64 x 64 walls. Stand-in palette built the same way, not any game\'s data.', colours: 256, bits: [8, 8, 8], dither: 'none', fixed: 'quake', glow: 224, maxSize: 256,
    memory: (w, h) => ({ bytes: Math.round(w * h * (1 + 1 / 4 + 1 / 16 + 1 / 64)), limit: 0, what: 'with its three mip levels' }) },
  { id: 'doom', name: '90s 3D shooter B (shared 256-colour palette)', help: '64 x 64 flats in one shared palette of ramps. Stand-in palette built the same way, not any game\'s data.', colours: 256, bits: [8, 8, 8], dither: 'none', fixed: 'doom', maxSize: 128,
    memory: (w, h) => ({ bytes: w * h, limit: 0, what: '' }) },
  { id: 'voodoo', name: 'Late-90s 3D card: 16-bit dithered', help: 'RGB 565 with the 4 x 4 ordered dither, 256 x 256 most. 2 MB texture memory on the first cards.', colours: 0, bits: [5, 6, 5], dither: 'bayer4', maxSize: 256,
    memory: (w, h) => ({ bytes: Math.round(w * h * 2 * 4 / 3), limit: kb(2048), what: 'of 2 MB texture memory (with mipmaps)' }) },
  { id: 'dc', name: 'Late-90s 128-bit Disc Console: 16-bit', help: 'RGB 565, 8 MB video memory (VQ compression could make it 1/8th).', colours: 0, bits: [5, 6, 5], dither: 'none', maxSize: 1024,
    memory: (w, h) => ({ bytes: w * h * 2, limit: kb(8192), what: 'of 8 MB video memory' }) },
  { id: 'ps2-8', name: 'Retro 128-bit Disc Console: 8-bit (256 colours)', help: '256 colours from 32-bit colour (with alpha). 4 MB of video memory shared with the screen.', colours: 256, bits: [8, 8, 8], dither: 'none', maxSize: 512,
    memory: (w, h) => ({ bytes: w * h + 1024, limit: kb(4096), what: 'of 4 MB video memory' }) },
  { id: 'ps2-4', name: 'Retro 128-bit Disc Console: 4-bit (16 colours)', help: '16 colours from 32-bit colour.', colours: 16, bits: [8, 8, 8], dither: 'none', maxSize: 512,
    memory: (w, h) => ({ bytes: w * h / 2 + 64, limit: kb(4096), what: 'of 4 MB video memory' }) },
];
export const eraById = (id?: string) => ERAS.find((e) => e.id === id);

const q = (v: number, bits: number) => { const m = (1 << bits) - 1; return Math.round(Math.min(1, Math.max(0, v)) * m) / m; };

/** The stand-in shared palettes: 16 ramps x 16 shades, dark to light. */
export function fixedPalette(kind: 'quake' | 'doom'): number[][] {
  const hues = kind === 'quake'
    ? [[1, 1, 1], [0.55, 0.42, 0.3], [0.5, 0.5, 0.62], [0.45, 0.52, 0.3], [0.7, 0.25, 0.15], [0.75, 0.55, 0.3], [0.68, 0.5, 0.42], [0.7, 0.6, 0.45], [0.55, 0.35, 0.5], [0.6, 0.45, 0.6], [0.6, 0.55, 0.5], [0.45, 0.55, 0.5], [0.9, 0.85, 0.3], [0.35, 0.4, 0.85], [1, 0.55, 0.15], [1, 0.25, 0.1]]
    : [[1, 1, 1], [0.6, 0.45, 0.35], [0.85, 0.15, 0.1], [0.55, 0.5, 0.4], [0.45, 0.55, 0.3], [0.6, 0.4, 0.25], [0.5, 0.5, 0.5], [0.7, 0.6, 0.4], [0.3, 0.35, 0.8], [0.9, 0.7, 0.4], [0.95, 0.85, 0.2], [0.6, 0.3, 0.6], [0.4, 0.6, 0.6], [0.8, 0.55, 0.45], [1, 0.5, 0.1], [0.3, 0.7, 0.3]];
  const out: number[][] = [];
  for (const h of hues) for (let k = 0; k < 16; k++) { const t = kind === 'quake' ? (k + 0.5) / 16 : 1 - (k + 0.5) / 16; out.push(h.map((c) => Math.min(1, c * t * 1.25))); }
  return out;
}
/** A palette of n colours for this picture (median cut in the era's colour depth; deterministic). */
export function fitPalette(rgba: Float32Array, n: number, bits: [number, number, number]): number[][] {
  const px: number[][] = [];
  const step = Math.max(1, Math.floor(rgba.length / 4 / 65536));
  for (let i = 0; i < rgba.length / 4; i += step) if (rgba[i * 4 + 3] > 0.5) px.push([q(rgba[i * 4], bits[0]), q(rgba[i * 4 + 1], bits[1]), q(rgba[i * 4 + 2], bits[2])]);
  if (!px.length) return [[0, 0, 0]];
  let boxes = [px];
  while (boxes.length < n) {
    let bi = -1, bc = 0, br = -1;
    boxes.forEach((b, i) => { if (b.length < 2) return; for (let c = 0; c < 3; c++) { let lo = 1, hi = 0; for (const p of b) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c]; } if (hi - lo > br) { br = hi - lo; bi = i; bc = c; } } });
    if (bi < 0 || br <= 0) break;
    const b = boxes[bi].sort((x, y) => x[bc] - y[bc]), m = b.length >> 1;
    boxes.splice(bi, 1, b.slice(0, m), b.slice(m));
  }
  return boxes.map((b) => [0, 1, 2].map((c) => q(b.reduce((s, p) => s + p[c], 0) / b.length, bits[c])));
}
export interface EraResult { rgba: Float32Array; palette: number[][] | null; glow: Float32Array | null }
/** The colour as the era kept it. Alpha becomes on/off (1-bit), as these machines had. */
export function applyEra(rgba: Float32Array, w: number, h: number, era: Era, palette?: number[][] | null): EraResult {
  const o = new Float32Array(rgba.length), n = w * h;
  const pal = era.colours ? (era.fixed ? fixedPalette(era.fixed) : palette ?? fitPalette(rgba, era.colours, era.bits)) : null;
  const glow = era.glow !== undefined ? new Float32Array(n * 4) : null;
  const cache = new Map<number, number>();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = i * 4;
    const d = era.dither === 'none' ? 0 : (bayerAt(x, y, era.dither === 'bayer2' ? 2 : 4) - 0.5);
    let r = rgba[j], g = rgba[j + 1], b = rgba[j + 2];
    if (d) { r += d / ((1 << era.bits[0]) - 1); g += d / ((1 << era.bits[1]) - 1); b += d / ((1 << era.bits[2]) - 1); }
    r = q(r, era.bits[0]); g = q(g, era.bits[1]); b = q(b, era.bits[2]);
    if (pal) {
      const key = Math.round(r * 255) << 16 | Math.round(g * 255) << 8 | Math.round(b * 255);
      let k = cache.get(key);
      if (k === undefined) { let best = 1e9; k = 0; for (let m = 0; m < pal.length; m++) { const p = pal[m], e = (p[0] - r) ** 2 * 0.3 + (p[1] - g) ** 2 * 0.59 + (p[2] - b) ** 2 * 0.11; if (e < best) { best = e; k = m; } } cache.set(key, k); }
      [r, g, b] = pal[k];
      if (glow && k >= era.glow!) { glow[j] = r; glow[j + 1] = g; glow[j + 2] = b; glow[j + 3] = 1; }
    }
    o[j] = r; o[j + 1] = g; o[j + 2] = b; o[j + 3] = rgba[j + 3] >= 0.5 ? 1 : 0;
  }
  return { rgba: o, palette: pal, glow };
}
export function memoryLine(era: Era, w: number, h: number): { text: string; over: boolean } {
  const m = era.memory(w, h), size = m.bytes >= 1024 ? `${(m.bytes / 1024).toFixed(m.bytes < 10240 ? 1 : 0)} KB` : `${m.bytes} bytes`;
  const over = (m.limit > 0 && m.bytes > m.limit) || w > era.maxSize || h > era.maxSize;
  const pc = m.limit ? ` = ${Math.round(m.bytes / m.limit * 100)} % ${m.what}` : m.what ? ` ${m.what}` : '';
  return { text: `${size}${pc}.${w > era.maxSize || h > era.maxSize ? ` Bigger than the era's ${era.maxSize} x ${era.maxSize}.` : ''}`, over };
}
