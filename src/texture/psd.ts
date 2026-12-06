// TEXTURE tab: layered Photoshop files (.psd). One file per map, every layer kept as a Photoshop layer with its name,
// opacity, blend mode, clipping and hidden state, so a set can go to Photoshop and back as layers, not one flat picture.
// Written from Adobe's "Photoshop File Formats Specification" (uncompressed channels). 16-bit sets write 16-bit files,
// with the layers in an 'Lr16' block as Photoshop does. Adjustment layers have no plain-pixel equal, so they arrive as a
// pixel layer of the picture at that point ("baked"); everything else is exact.
import { TextureSet, Layer, MapId, Blend, mapInfo } from './set';
import { composite, flatten } from './composite';

const KEYS: Record<Blend, string> = {
  normal: 'norm', multiply: 'mul ', screen: 'scrn', overlay: 'over', softlight: 'sLit', hardlight: 'hLit', add: 'lddg',
  subtract: 'fsub', darken: 'dark', lighten: 'lite', dodge: 'div ', burn: 'idiv', difference: 'diff', divide: 'fdiv',
  hue: 'hue ', saturation: 'sat ', colour: 'colr', luminosity: 'lum ', replace: 'norm',
};

class Out {
  private parts: Uint8Array[] = []; len = 0;
  bytes(b: Uint8Array) { this.parts.push(b); this.len += b.length; }
  u8(v: number) { this.bytes(Uint8Array.of(v & 255)); }
  u16(v: number) { this.bytes(Uint8Array.of((v >> 8) & 255, v & 255)); }
  u32(v: number) { this.bytes(Uint8Array.of((v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255)); }
  str(s: string) { for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i)); }
  zero(n: number) { this.bytes(new Uint8Array(n)); }
  done() { const o = new Uint8Array(this.len); let p = 0; for (const b of this.parts) { o.set(b, p); p += b.length; } return o; }
}

interface PsdLayer { name: string; rgba: Float32Array; opacity: number; blend: Blend; clip: boolean; hidden: boolean }

/** One channel (0 R, 1 G, 2 B, 3 A) as big-endian samples. */
function channel(rgba: Float32Array, k: number, n: number, bits: 8 | 16) {
  const o = new Uint8Array(n * bits / 8);
  for (let i = 0; i < n; i++) {
    const v = Math.min(1, Math.max(0, rgba[i * 4 + k]));
    if (bits === 8) o[i] = Math.round(v * 255); else { const q = Math.round(v * 65535); o[i * 2] = q >> 8; o[i * 2 + 1] = q & 255; }
  }
  return o;
}
/** Pascal name padded to a multiple of 4 (Latin-1; other letters become ?). */
function pascal(o: Out, name: string) {
  const s = Array.from(name.slice(0, 255)).map((c) => (c.charCodeAt(0) < 256 ? c : '?')).join('');
  o.u8(s.length); o.str(s); o.zero((4 - ((s.length + 1) % 4)) % 4);
}

function layerInfo(layers: PsdLayer[], w: number, h: number, bits: 8 | 16): Uint8Array {
  const n = w * h, chLen = 2 + n * bits / 8, o = new Out();
  o.u16(layers.length);
  for (const L of layers) {
    o.u32(0); o.u32(0); o.u32(h); o.u32(w);           // top, left, bottom, right
    o.u16(4);
    for (const id of [-1, 0, 1, 2]) { o.u16(id & 0xffff); o.u32(chLen); }
    o.str('8BIM'); o.str(KEYS[L.blend]);
    o.u8(Math.round(Math.min(1, Math.max(0, L.opacity)) * 255)); o.u8(L.clip ? 1 : 0); o.u8(L.hidden ? 2 : 0); o.u8(0);
    const extra = new Out(); extra.u32(0); extra.u32(0); pascal(extra, L.name);
    o.u32(extra.len); o.bytes(extra.done());
  }
  for (const L of layers) for (const k of [3, 0, 1, 2]) { o.u16(0); o.bytes(channel(L.rgba, k, n, bits)); }
  if (o.len % 2) o.u8(0);
  return o.done();
}

/** A layered PSD of one map: the base, then every layer of the set that takes part in it (bottom first). */
export function psdOfMap(s: TextureSet, m: MapId): Uint8Array {
  const bits = s.bits === 16 ? 16 : 8, w = s.w, h = s.h, info = mapInfo(m);
  const base = s.base[m] ?? info.base, bRgba = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    if (info.c === 2) { bRgba[i * 4] = bRgba[i * 4 + 1] = bRgba[i * 4 + 2] = base[0]; bRgba[i * 4 + 3] = base[1]; }
    else for (let k = 0; k < 4; k++) bRgba[i * 4 + k] = base[k];
  }
  const layers: PsdLayer[] = [{ name: 'Base', rgba: bRgba, opacity: 1, blend: 'normal', clip: false, hidden: false }];
  for (const L of s.layers) {
    const used = L.kind === 'adjust' ? m === 'color' : L.kind === 'fill' ? !!L.fill?.[m] : !!L.maps[m];
    if (!used) continue;
    if (L.kind === 'adjust') { // the picture up to and with this adjustment, as pixels
      const rgba = new Float32Array(w * h * 4);
      composite({ ...s, layers: s.layers.map((x) => x === L ? { ...x, visible: true } : x) }, m, rgba, undefined, { upTo: L.id });
      layers.push({ name: `${L.name} (adjustment, baked)`, rgba, opacity: 1, blend: 'normal', clip: false, hidden: !L.visible });
      continue;
    }
    const alone: Layer = { ...L, visible: true, opacity: 1, blend: 'normal', clip: false };
    const rgba = flatten({ ...s, layers: [alone] }, m, { noBase: true });
    layers.push({ name: L.name, rgba, opacity: L.opacity, blend: L.blend, clip: L.clip, hidden: !L.visible });
  }
  const merged = flatten(s, m), n = w * h;
  const o = new Out();
  o.str('8BPS'); o.u16(1); o.zero(6); o.u16(4); o.u32(h); o.u32(w); o.u16(bits); o.u16(3);
  o.u32(0); o.u32(0);                                  // colour mode data, image resources
  let li = layerInfo(layers, w, h, bits);
  if (bits === 16 && li.length % 4) { const p = new Uint8Array(li.length + 4 - li.length % 4); p.set(li); li = p; }
  if (bits === 8) { o.u32(4 + li.length + 4); o.u32(li.length); o.bytes(li); o.u32(0); }
  else { // 16-bit: Photoshop keeps the layers in an 'Lr16' block after an empty layer info
    o.u32(4 + 4 + 12 + li.length); o.u32(0); o.u32(0); o.str('8BIM'); o.str('Lr16'); o.u32(li.length); o.bytes(li);
  }
  o.u16(0);                                            // merged picture, uncompressed, planar
  for (const k of [0, 1, 2, 3]) o.bytes(channel(merged, k, n, bits));
  return o.done();
}

/** One layered PSD per map in the set (Normal is made from Height, so it is not a layered map). */
export function psdFiles(s: TextureSet, folder: string, base: string): { name: string; data: Uint8Array }[] {
  return s.maps.filter((m) => m !== 'normal').map((m) => ({ name: `${folder}/${base}_${mapInfo(m).name.split(/[^A-Za-z0-9]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')}_layers.psd`, data: psdOfMap(s, m) }));
}
