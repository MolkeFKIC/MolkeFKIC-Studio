// TEXTURE tools: symmetry. One stroke becomes several: mirrored across a line, or turned round a centre (radial).
// The mirror lines can sit anywhere, not only in the middle of the sheet.
import { Stroke, Brush, PaintCtx } from '../brush';
import { Rect, unionRect } from '../plane';
import { MapId } from '../set';

export interface Symmetry { mode: 'off' | 'x' | 'y' | 'xy' | 'radial'; cx: number; cy: number; arms: number }
export const SYM_OFF: Symmetry = { mode: 'off', cx: 0, cy: 0, arms: 6 };
export const SYM_MODES: [Symmetry['mode'], string][] = [['off', 'Off'], ['x', 'Left and right'], ['y', 'Top and bottom'], ['xy', 'Both (four ways)'], ['radial', 'Turn round a centre']];

/** Every place one point is copied to, the point itself first. */
export function copies(sym: Symmetry, x: number, y: number): [number, number][] {
  const mx = 2 * sym.cx - x, my = 2 * sym.cy - y;
  switch (sym.mode) {
    case 'x': return [[x, y], [mx, y]];
    case 'y': return [[x, y], [x, my]];
    case 'xy': return [[x, y], [mx, y], [x, my], [mx, my]];
    case 'radial': {
      const n = Math.max(2, Math.min(32, Math.round(sym.arms))), out: [number, number][] = [];
      for (let k = 0; k < n; k++) { const a = k * 2 * Math.PI / n, c = Math.cos(a), s = Math.sin(a); out.push([sym.cx + (x - sym.cx) * c - (y - sym.cy) * s, sym.cy + (x - sym.cx) * s + (y - sym.cy) * c]); }
      return out;
    }
    default: return [[x, y]];
  }
}

/** One brush stroke that paints every copy. Use it where you would use `Stroke`; leave ctx.mirrorX and mirrorY off. */
export class SymmetricStroke {
  private strokes: Stroke[];
  constructor(b: Brush, c: PaintCtx, private sym: Symmetry) {
    const n = copies(sym, 0, 0).length;
    this.strokes = Array.from({ length: n }, (_, i) => new Stroke({ ...b, seed: b.seed + i * 101 }, { ...c, mirrorX: false, mirrorY: false }));
  }
  get maps(): MapId[] { return this.strokes[0].maps; }
  to(x: number, y: number, p: number) { copies(this.sym, x, y).forEach(([cx, cy], i) => this.strokes[i].to(cx, cy, p)); }
  hold() { for (const s of this.strokes) s.hold(); }
  /** The area changed since the last call. */
  takeDirty(): Rect | null {
    let r: Rect | null = null;
    for (const s of this.strokes) { if (s.dirty) { r = unionRect(r, s.dirty); s.dirty = null; } }
    return r;
  }
}
