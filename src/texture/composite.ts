// TEXTURE tab: putting the layers together. Every map is flattened the same way (straight alpha, the W3C blend
// formulas Photoshop also follows), into a 0..1 float RGBA picture the size of the set. Scalar maps come out as
// grey (v, v, v, a). Only a rectangle is redone while you paint.
import { TextureSet, Layer, MapId, Blend, Adjust, mapInfo, newLayer, planeOf, isMaterialLayer, nv } from './set';
import { Rect } from './plane';

export const lum = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;
function clipColour(c: number[]) {
  const l = lum(c[0], c[1], c[2]), n = Math.min(c[0], c[1], c[2]), x = Math.max(c[0], c[1], c[2]);
  if (n < 0) for (let k = 0; k < 3; k++) c[k] = l + (c[k] - l) * l / ((l - n) || 1e-9);
  if (x > 1) for (let k = 0; k < 3; k++) c[k] = l + (c[k] - l) * (1 - l) / ((x - l) || 1e-9);
  return c;
}
const setLum = (c: number[], l: number) => { const d = l - lum(c[0], c[1], c[2]); return clipColour([c[0] + d, c[1] + d, c[2] + d]); };
const sat = (c: number[]) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
function setSat(c: number[], s: number) {
  const o = [0, 0, 0], idx = [0, 1, 2].sort((a, b) => c[a] - c[b]), mn = idx[0], md = idx[1], mx = idx[2];
  if (c[mx] > c[mn]) { o[md] = (c[md] - c[mn]) * s / (c[mx] - c[mn]); o[mx] = s; }
  return o;
}
const soft = (b: number, s: number) => s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b)
  : b + (2 * s - 1) * ((b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)) - b);
function sep(m: Blend, b: number, s: number): number {
  switch (m) {
    case 'multiply': return b * s;
    case 'screen': return b + s - b * s;
    case 'overlay': return b <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
    case 'hardlight': return s <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
    case 'softlight': return soft(b, s);
    case 'add': return Math.min(1, b + s);
    case 'subtract': return Math.max(0, b - s);
    case 'darken': return Math.min(b, s);
    case 'lighten': return Math.max(b, s);
    case 'dodge': return b === 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s));
    case 'burn': return b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s);
    case 'difference': return Math.abs(b - s);
    case 'divide': return s <= 0 ? 1 : Math.min(1, b / s);
    default: return s;
  }
}
/** B(Cb, Cs): the blended colour before alpha. */
export function blendRgb(m: Blend, b: number[], s: number[], out: number[]) {
  if (m === 'normal' || m === 'replace') { out[0] = s[0]; out[1] = s[1]; out[2] = s[2]; return; }
  if (m === 'hue') { const r = setLum(setSat(s, sat(b)), lum(b[0], b[1], b[2])); out[0] = r[0]; out[1] = r[1]; out[2] = r[2]; return; }
  if (m === 'saturation') { const r = setLum(setSat(b, sat(s)), lum(b[0], b[1], b[2])); out[0] = r[0]; out[1] = r[1]; out[2] = r[2]; return; }
  if (m === 'colour') { const r = setLum(s, lum(b[0], b[1], b[2])); out[0] = r[0]; out[1] = r[1]; out[2] = r[2]; return; }
  if (m === 'luminosity') { const r = setLum(b, lum(s[0], s[1], s[2])); out[0] = r[0]; out[1] = r[1]; out[2] = r[2]; return; }
  out[0] = sep(m, b[0], s[0]); out[1] = sep(m, b[1], s[1]); out[2] = sep(m, b[2], s[2]);
}

// ---------- adjustment layers ----------
function rgb2hsl(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hsl2rgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { t = ((t % 1) + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
export { rgb2hsl, hsl2rgb };
export const hexRgb = (h: string): number[] => { const n = parseInt(h.replace('#', '').padEnd(6, '0').slice(0, 6), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
export const rgbHex = (c: ArrayLike<number>) => '#' + [0, 1, 2].map((k) => Math.round(Math.min(1, Math.max(0, c[k])) * 255).toString(16).padStart(2, '0')).join('');

/** One adjustment applied to a colour (in place). */
export function adjustRgb(a: Adjust, c: number[]) {
  const p = a.p;
  switch (a.kind) {
    case 'levels': { // in black, in white, gamma, out black, out white
      for (let k = 0; k < 3; k++) {
        let v = (c[k] - (p.inLo ?? 0)) / (((p.inHi ?? 1) - (p.inLo ?? 0)) || 1e-6); v = Math.min(1, Math.max(0, v));
        v = Math.pow(v, 1 / (p.gamma ?? 1)); c[k] = (p.outLo ?? 0) + v * ((p.outHi ?? 1) - (p.outLo ?? 0));
      } break;
    }
    case 'hsl': { const [h, s, l] = rgb2hsl(c[0], c[1], c[2]);
      const nl = (p.light ?? 0) >= 0 ? l + (1 - l) * (p.light ?? 0) : l * (1 + (p.light ?? 0));
      const r = hsl2rgb(h + (p.hue ?? 0) / 360, Math.min(1, Math.max(0, s * (1 + (p.sat ?? 0)))), nl); c[0] = r[0]; c[1] = r[1]; c[2] = r[2]; break; }
    case 'brightness': for (let k = 0; k < 3; k++) c[k] = (c[k] - 0.5) * (1 + (p.contrast ?? 0)) + 0.5 + (p.bright ?? 0); break;
    case 'balance': { const l = lum(c[0], c[1], c[2]), wS = 1 - Math.min(1, l * 2), wH = Math.max(0, l * 2 - 1), wM = 1 - wS - wH;
      c[0] += (p.sr ?? 0) * wS + (p.mr ?? 0) * wM + (p.hr ?? 0) * wH; c[1] += (p.sg ?? 0) * wS + (p.mg ?? 0) * wM + (p.hg ?? 0) * wH; c[2] += (p.sb ?? 0) * wS + (p.mb ?? 0) * wM + (p.hb ?? 0) * wH; break; }
    case 'invert': for (let k = 0; k < 3; k++) c[k] = 1 - c[k]; break;
    case 'threshold': { const v = lum(c[0], c[1], c[2]) >= (p.level ?? 0.5) ? 1 : 0; c[0] = c[1] = c[2] = v; break; }
    case 'posterise': { const n = Math.max(2, Math.round(p.levels ?? 4)) - 1; for (let k = 0; k < 3; k++) c[k] = Math.round(c[k] * n) / n; break; }
    case 'desaturate': { const l = lum(c[0], c[1], c[2]); c[0] = c[1] = c[2] = l; break; }
    case 'exposure': { const m = Math.pow(2, p.stops ?? 0); for (let k = 0; k < 3; k++) c[k] = Math.pow(Math.min(1, Math.pow(c[k], 2.2) * m), 1 / 2.2); break; }
    case 'vibrance': { const mx = Math.max(c[0], c[1], c[2]), av = (c[0] + c[1] + c[2]) / 3, amt = (mx - av) * -3 * (p.amount ?? 0);
      for (let k = 0; k < 3; k++) c[k] += (mx - c[k]) * amt; break; }
    case 'tint': { const t = hexRgb(a.colours?.[0] ?? '#ff9900'), d = p.density ?? 0.25, l = lum(c[0], c[1], c[2]);
      for (let k = 0; k < 3; k++) c[k] = c[k] * (1 - d) + c[k] * t[k] * d * 2; if (p.keepLight) { const r = setLum(c, l); c[0] = r[0]; c[1] = r[1]; c[2] = r[2]; } break; }
    case 'gradmap': { const cs = (a.colours ?? ['#000000', '#ffffff']).map(hexRgb), l = Math.min(1, Math.max(0, lum(c[0], c[1], c[2]))) * (cs.length - 1);
      const i = Math.min(cs.length - 2, Math.floor(l)), f = l - i; for (let k = 0; k < 3; k++) c[k] = cs[i][k] * (1 - f) + cs[i + 1][k] * f; break; }
    case 'curves': { // a smooth curve through (0,0) (0.25,q1) (0.5,q2) (0.75,q3) (1,1)
      const ys = [0, p.q1 ?? 0.25, p.q2 ?? 0.5, p.q3 ?? 0.75, 1];
      for (let k = 0; k < 3; k++) { const x = Math.min(1, Math.max(0, c[k])) * 4, i = Math.min(3, Math.floor(x)), t = x - i;
        const y0 = ys[Math.max(0, i - 1)], y1 = ys[i], y2 = ys[i + 1], y3 = ys[Math.min(4, i + 2)];
        c[k] = 0.5 * (2 * y1 + (-y0 + y2) * t + (2 * y0 - 5 * y1 + 4 * y2 - y3) * t * t + (-y0 + 3 * y1 - 3 * y2 + y3) * t * t * t); } break; }
  }
  for (let k = 0; k < 3; k++) c[k] = Math.min(1, Math.max(0, c[k]));
}

/** Which layers take part in a map (bottom first). Adjustment layers act on Colour only. */
const layersFor = (s: TextureSet, m: MapId, hide?: (L: Layer) => boolean) => s.layers.filter((L) => L.visible && !(hide && hide(L)) &&
  (L.kind === 'adjust' ? m === 'color' : L.kind === 'fill' ? !!L.fill?.[m] : !!L.maps[m]));

/** Flatten map `m` over rect `r` into `out` (w*h*4 floats, straight alpha). `upTo`: stop after this layer (for "sample this layer and below"). */
export function composite(s: TextureSet, m: MapId, out: Float32Array, r: Rect = { x: 0, y: 0, w: s.w, h: s.h }, o: { upTo?: number; hide?: (L: Layer) => boolean; noBase?: boolean } = {}) {
  const info = mapInfo(m), sc = info.c === 2;
  let Ls = layersFor(s, m, o.hide);
  if (o.upTo !== undefined) { const i = s.layers.findIndex((L) => L.id === o.upTo); if (i >= 0) Ls = Ls.filter((L) => s.layers.indexOf(L) <= i); }
  const base = s.base[m] ?? info.base;
  const px = new Float32Array(4), mk = new Float32Array(1), B = [0, 0, 0], S = [0, 0, 0], R = [0, 0, 0];
  const isNormal = m === 'normal';
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    let cr: number, cg: number, cb: number, ca: number;
    if (o.noBase) { cr = cg = cb = ca = 0; }
    else if (sc) { cr = cg = cb = base[0]; ca = base[1]; } else { cr = base[0]; cg = base[1]; cb = base[2]; ca = base[3]; }
    let clipA = 1;
    for (const L of Ls) {
      let sa: number;
      if (L.kind === 'adjust') {
        sa = L.opacity; if (L.mask) { L.mask.px(x, y, mk); sa *= mk[0]; }
        if (L.clip) sa *= clipA;
        if (sa <= 0) continue;
        B[0] = cr; B[1] = cg; B[2] = cb; adjustRgb(L.adjust!, B);
        cr += (B[0] - cr) * sa; cg += (B[1] - cg) * sa; cb += (B[2] - cb) * sa;
        continue;
      }
      if (L.kind === 'fill') {
        const v = L.fill![m]!; sa = 1;
        if (sc) { S[0] = S[1] = S[2] = v[0]; } else { S[0] = v[0]; S[1] = v[1]; S[2] = v[2]; }
      } else {
        L.maps[m]!.px(x, y, px);
        if (sc) { S[0] = S[1] = S[2] = px[0]; sa = px[1]; } else { S[0] = px[0]; S[1] = px[1]; S[2] = px[2]; sa = px[3]; }
      }
      if (L.mask) { L.mask.px(x, y, mk); sa *= mk[0]; }
      if (L.clip) sa *= clipA; else clipA = sa;
      sa *= L.opacity;
      if (sa <= 0) continue;
      if (L.blend === 'replace') { cr = cr + (S[0] - cr) * sa; cg = cg + (S[1] - cg) * sa; cb = cb + (S[2] - cb) * sa; ca = ca + (1 - ca) * sa; continue; }
      if (isNormal) { // normals: mix the slopes, then make unit length again
        const nx = (cr * 2 - 1) * (1 - sa) + (S[0] * 2 - 1) * sa, ny = (cg * 2 - 1) * (1 - sa) + (S[1] * 2 - 1) * sa, nz = (cb * 2 - 1) * (1 - sa) + (S[2] * 2 - 1) * sa;
        const l = Math.hypot(nx, ny, nz) || 1; cr = nx / l * 0.5 + 0.5; cg = ny / l * 0.5 + 0.5; cb = nz / l * 0.5 + 0.5; ca = ca + (1 - ca) * sa; continue;
      }
      B[0] = cr; B[1] = cg; B[2] = cb; blendRgb(L.blend, B, S, R);
      const ao = sa + ca * (1 - sa);
      if (ao <= 0) { cr = cg = cb = ca = 0; continue; }
      const kS = sa * (1 - ca), kB = sa * ca, kO = (1 - sa) * ca;
      cr = (kS * S[0] + kB * R[0] + kO * cr) / ao; cg = (kS * S[1] + kB * R[1] + kO * cg) / ao; cb = (kS * S[2] + kB * R[2] + kO * cb) / ao; ca = ao;
    }
    const i = (y * s.w + x) * 4; out[i] = cr; out[i + 1] = cg; out[i + 2] = cb; out[i + 3] = ca;
  }
}
/** A whole flattened map. */
export function flatten(s: TextureSet, m: MapId, o: { hide?: (L: Layer) => boolean; noBase?: boolean } = {}): Float32Array {
  const out = new Float32Array(s.w * s.h * 4); composite(s, m, out, undefined, o); return out;
}

/**
 * A flat picture copy of one material layer (a fill layer, or a paint layer made by a generator): its own pixels with
 * its mask and opacity already applied, as a normal paint layer with the same blend and clip. It lands above the
 * original, and the original is hidden, never deleted. Returns null for a layer that cannot stand alone:
 * adjustment layers (they act on what lies under them), layers that set the Normal map, and a layer with clipped
 * layers above it (they would lose their base).
 */
export function bakeMaterialLayer(s: TextureSet, L: Layer): Layer | null {
  if (!isMaterialLayer(L) || L.kind === 'adjust' || L.fill?.normal || L.maps.normal) return null;
  const at = s.layers.indexOf(L);
  if (s.layers[at + 1]?.clip) return null;
  const n = newLayer(s, `${L.name} (picture)`), shown = L.visible, blend = L.blend;
  L.visible = true; if (blend === 'replace') L.blend = 'normal'; // on a bare backdrop Replace would darken the colour; over a solid base the two give the same result
  try { for (const m of s.maps) {
    if (!(L.kind === 'fill' ? L.fill?.[m] : L.maps[m])) continue;
    const f = new Float32Array(s.w * s.h * 4);
    composite(s, m, f, undefined, { hide: (x) => x.id !== L.id, noBase: true });
    const c = mapInfo(m).c, o = c === 4 ? f : new Float32Array(s.w * s.h * 2);
    if (c === 2) for (let k = 0; k < s.w * s.h; k++) { o[k * 2] = f[k * 4]; o[k * 2 + 1] = f[k * 4 + 3]; }
    planeOf(s, n, m).fromFloat(o);
  } } finally { L.visible = shown; L.blend = blend; }
  n.blend = blend === 'replace' ? 'normal' : blend; n.clip = L.clip; n.ver = nv();
  return n;
}
