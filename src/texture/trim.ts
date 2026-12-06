// TEXTURE tab: trim sheets and atlases. A trim sheet is a stack of strips that tile sideways (mouldings, skirting,
// panels, pipes); each strip can have a bevelled, rounded, grooved or stepped edge baked into Height, so one flat
// strip reads as a moulding in the game. The .trim.json goes to the Blender add-on, which snaps faces onto a strip.
// The atlas packer lays several pictures on one sheet with padding (edge pixels repeated outward so mipmaps never
// bleed between parts) and writes where each one is.
import { TextureSet, TrimStrip, AtlasItem } from './set';

export const PROFILES: [TrimStrip['profile'], string][] = [
  ['flat', 'Flat'], ['bevel', 'Bevelled edges'], ['round', 'Rounded (pipe, rail)'], ['groove', 'Groove in the middle'], ['step', 'Stepped moulding'], ['ridge', 'Ridge in the middle'],
];
/** Even strips filling the sheet. */
export function evenStrips(h: number, n: number): TrimStrip[] {
  const out: TrimStrip[] = [];
  for (let k = 0; k < n; k++) out.push({ name: `Strip ${k + 1}`, y0: Math.round(h * k / n), y1: Math.round(h * (k + 1) / n), profile: 'bevel', bevel: 6, depth: 0.25 });
  return out;
}
/** Height (0..1, 0.5 flat) across one strip at row offset t pixels from its top, strip height H. */
export function profileAt(st: TrimStrip, t: number, H: number): number {
  const b = Math.max(1, st.bevel), d = st.depth, u = (t + 0.5) / H, e = Math.min(t + 0.5, H - t - 0.5);
  switch (st.profile) {
    case 'bevel': return 0.5 + d * (Math.min(1, e / b) - 1) + d * 0.5;
    case 'round': { const x = u * 2 - 1; return 0.5 - d * 0.5 + d * Math.sqrt(Math.max(0, 1 - x * x)); }
    case 'groove': { const c = Math.abs(u - 0.5) * H; return 0.5 + d * 0.5 - (c < b ? d * (1 - c / b) : 0) + d * (Math.min(1, e / b) - 1) * 0.5; }
    case 'ridge': { const c = Math.abs(u - 0.5) * H; return 0.5 + (c < b ? d * (1 - c / b) : 0) - d * 0.25; }
    case 'step': return 0.5 - d * 0.5 + d * (u < 0.33 ? 1 : u < 0.66 ? 0.6 : 0.25) * Math.min(1, e / b);
    default: return 0.5;
  }
}
/** The strips' edges as a Height plane (value, cover) for the whole sheet. */
export function trimHeight(s: TextureSet): Float32Array {
  const f = new Float32Array(s.w * s.h * 2);
  for (const st of s.trims ?? []) {
    const H = st.y1 - st.y0;
    for (let y = st.y0; y < st.y1; y++) { const v = Math.min(1, Math.max(0, profileAt(st, y - st.y0, H))); for (let x = 0; x < s.w; x++) { const i = (y * s.w + x) * 2; f[i] = v; f[i + 1] = 1; } }
  }
  return f;
}
export function trimJson(s: TextureSet, name: string): string {
  return JSON.stringify({ tool: 'MolkeFKIC Studio TEXTURE', kind: 'trim', name, width: s.w, height: s.h,
    strips: (s.trims ?? []).map((t) => ({ name: t.name, u0: 0, u1: 1, v0: 1 - t.y1 / s.h, v1: 1 - t.y0 / s.h, px: [t.y0, t.y1], profile: t.profile })) }, null, 2);
}

// ---------- atlas ----------
export interface AtlasPic { name: string; w: number; h: number; rgba: Float32Array }
/** Shelf-pack pictures (tallest first) into w x h with `pad` pixels round each. Returns the places, or null if they don't fit. */
export function pack(pics: AtlasPic[], W: number, H: number, pad: number): AtlasItem[] | null {
  const order = pics.map((_p, i) => i).sort((a, b) => pics[b].h - pics[a].h || pics[b].w - pics[a].w);
  const out: AtlasItem[] = new Array(pics.length);
  let x = 0, y = 0, shelf = 0;
  for (const i of order) {
    const p = pics[i], pw = p.w + pad * 2, ph = p.h + pad * 2;
    if (pw > W) return null;
    if (x + pw > W) { x = 0; y += shelf; shelf = 0; }
    if (y + ph > H) return null;
    out[i] = { name: p.name, x: x + pad, y: y + pad, w: p.w, h: p.h };
    x += pw; shelf = Math.max(shelf, ph);
  }
  return out;
}
/** Draw the packed pictures with their edge pixels repeated `pad` pixels outward (RGBA 0..1, w x h). */
export function atlasPicture(pics: AtlasPic[], items: AtlasItem[], W: number, H: number, pad: number): Float32Array {
  const o = new Float32Array(W * H * 4);
  pics.forEach((p, k) => {
    const it = items[k];
    for (let y = -pad; y < p.h + pad; y++) for (let x = -pad; x < p.w + pad; x++) {
      const X = it.x + x, Y = it.y + y; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const sx = Math.min(p.w - 1, Math.max(0, x)), sy = Math.min(p.h - 1, Math.max(0, y)), s = (sy * p.w + sx) * 4, d = (Y * W + X) * 4;
      o[d] = p.rgba[s]; o[d + 1] = p.rgba[s + 1]; o[d + 2] = p.rgba[s + 2]; o[d + 3] = p.rgba[s + 3];
    }
  });
  return o;
}
export function atlasJson(s: TextureSet, name: string): string {
  return JSON.stringify({ tool: 'MolkeFKIC Studio TEXTURE', kind: 'atlas', name, width: s.w, height: s.h,
    parts: (s.atlas ?? []).map((a) => ({ name: a.name, px: [a.x, a.y, a.w, a.h], uv: [a.x / s.w, 1 - (a.y + a.h) / s.h, (a.x + a.w) / s.w, 1 - a.y / s.h] })) }, null, 2);
}
