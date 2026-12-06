// TEXTURE tools: polygon fill and path stroke. Both paint into the layer's own maps, so a fill sets colour, roughness and
// the rest together, like a material brush.
import { Layer, MapId, TextureSet } from '../set';
import { Brush, PaintCtx, Stroke } from '../brush';
import { Rect, unionRect } from '../plane';
import { blur } from '../filters';
import { paintInto } from './over';
import { Pt, polygonCoverage, flattenPath } from './path';
import { Symmetry, SymmetricStroke, SYM_OFF } from './symmetry';

export interface FillOpts { opacity?: number; feather?: number; sel?: Uint8Array | null }
/** Fill a closed polygon with `values` (one value per map). Returns the area changed, or null. */
export function fillPolygon(s: TextureSet, L: Layer, pts: Pt[], into: MapId[], values: Partial<Record<MapId, number[]>>, o: FillOpts = {}): Rect | null {
  const pc = polygonCoverage(pts, s.w, s.h); if (!pc) return null;
  const { rect } = pc; let cov = pc.cov;
  if (o.feather && o.feather > 0) cov = blur(cov, rect.w, rect.h, 1, o.feather, false);
  const op = o.opacity ?? 1;
  paintInto(s, L, into, rect, (x, y) => {
    if (o.sel && !o.sel[y * s.w + x]) return 0;
    return cov[(y - rect.y) * rect.w + (x - rect.x)] * op;
  }, (m, _x, _y, out) => { const v = values[m]; if (v) for (let k = 0; k < 3; k++) out[k] = v[Math.min(k, v.length - 1)]; });
  return rect;
}

/** Draw a path with a brush: the points are smoothed, then the brush walks along them. Returns the area changed. */
export function strokePath(b: Brush, c: PaintCtx, pts: Pt[], o: { closed?: boolean; smooth?: number; symmetry?: Symmetry } = {}): Rect | null {
  const line = flattenPath(pts, { closed: o.closed, smooth: o.smooth, step: Math.max(0.5, b.size * Math.max(0.01, b.spacing) * 0.5) });
  if (o.closed && line.length) line.push({ ...line[0] });
  if (line.length < 2) return null;
  const sym = o.symmetry ?? SYM_OFF;
  if (sym.mode === 'off') { const st = new Stroke(b, c); for (const p of line) st.to(p.x, p.y, 1); return st.dirty; }
  const st = new SymmetricStroke(b, c, sym); let r: Rect | null = null;
  for (const p of line) { st.to(p.x, p.y, 1); const d = st.takeDirty(); if (d) r = unionRect(r, d); }
  return r;
}
