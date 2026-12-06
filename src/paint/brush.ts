// The painting styles: Paint, Wash, Shade, Chalk and Air Brush.
// From the DPB 7000 brochure: "the more pressure is applied, the more paint is deposited";
// "paints mix when applied thinly, but as the pressure is increased, the newly deposited paint becomes
// opaque"; Wash "always remains translucent so that underlying detail is never quite lost"; Shade controls
// the tonal range (tinting and shading); Chalk "add[s] texture to the brushed colour"; Air Brush gives
// "that perfect softness of transition". The exact maths were never published: these are measured
// imitations, and every number is in settings.json.
import { Store, YCC, PA, Mix } from './store';
import S from './settings.json';

// 'solid' (MolkeFKIC, 3 Dec 2026; not a machine style, stand-in): full colour in one pass whatever the pressure, for graphics.
export type Style = 'paint' | 'wash' | 'shade' | 'chalk' | 'airbrush' | 'solid';
export const STYLES: Style[] = ['paint', 'wash', 'shade', 'chalk', 'airbrush', 'solid'];
/** Each style's edge hardness when the app starts (0 = the air brush's soft fall-off, 100 = a hard edge). */
export const HARDNESS: Record<Style, number> = { paint: 100, wash: 100, shade: 100, chalk: 100, airbrush: 0, solid: 100 };

// A fixed paper grain for Chalk, the same wherever you draw (no pattern, no flicker).
let grain: Float32Array | null = null;
function grainAt(x: number, y: number, w: number) {
  if (!grain) {
    const G = 1024 * 1024; grain = new Float32Array(G);
    let s = 12345;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const coarse = new Float32Array(260 * 260).map(rnd);
    for (let yy = 0; yy < 1024; yy++) for (let xx = 0; xx < 1024; xx++) {
      const cx = xx / 4, cy = yy / 4, ix = Math.floor(cx), iy = Math.floor(cy), fx = cx - ix, fy = cy - iy;
      const c = (a: number, b: number) => coarse[(b % 256) * 260 + (a % 256)];
      const v = (c(ix, iy) * (1 - fx) + c(ix + 1, iy) * fx) * (1 - fy) + (c(ix, iy + 1) * (1 - fx) + c(ix + 1, iy + 1) * fx) * fy;
      grain[yy * 1024 + xx] = v * 0.65 + rnd() * 0.35;
    }
  }
  void w;
  return grain[((y & 1023) << 10) | (x & 1023)];
}

export interface BrushState {
  style: Style;
  size: number;        // diameter in TV lines
  colour: YCC;
  /** Eraser: when set, the brush paints this picture back instead of a colour (a clean black, key-off picture
   *  to rub out, or the last saved picture to restore). Same shape, size and pressure as the chosen style. */
  erase?: Store | null;
  /** density 0..100% (later machines' brush menu): scales how much each stroke lays down. Missing = 100%. */
  density?: number;
  /** hardness 0..100 (MolkeFKIC, 3 Dec 2026): how much of the brush is full strength before the edge falls away.
   *  100 = hard (a one-pixel smooth rim), 0 = the air brush's soft curve. Missing = the style's default. */
  hardness?: number;
}

/** Opacity a stroke reaches at this pressure (heavy = solid). */
export function strength(p: number) { return Math.min(1, Math.pow(Math.max(0, p), S.pressureCurve) * 1.15); }

/** One dab of the brush at (cx, cy) in store pixels. `protect` is the stencil (0 = blocked). */
export function dab(st: Store, b: BrushState, cx: number, cy: number, pressure: number,
  protect: (x: number, y: number) => number, target: 'picture' | 'stencil' = 'picture', sten?: Uint8Array) {
  const ry = b.size / 2, rx = ry / PA;
  const soft = b.style === 'airbrush';
  const hard = Math.max(0, Math.min(100, b.hardness ?? HARDNESS[b.style])) / 100;
  let a: number;
  const dens = (b.density ?? 100) / 100;
  if (b.style === 'airbrush') a = S.airbrushFlow * Math.max(0.05, pressure) * dens;
  else if (b.style === 'solid' && !b.erase) a = dens;
  else {
    // dabs overlap about 1/spacing times; pick a per-dab amount that adds up to the stroke's strength
    const n = Math.max(1, 1 / S.paintSpacing);
    // the eraser reaches full strength at the mouse's pressure, so a mouse rubs out cleanly; light pen pressure rubs out partly
    const st0 = (b.erase ? Math.min(1, strength(pressure) / strength(S.mousePressure)) : strength(pressure)) * dens;
    a = 1 - Math.pow(1 - Math.min(b.erase ? 1 : 0.999, st0), 1 / n);
  }
  const mix: Mix = b.style === 'wash' ? 'wash' : b.style === 'shade' ? 'shade' : 'paint';
  const chalk = b.style === 'chalk';
  const cover = (x: number, y: number) => {
    const dx = (x - cx) / rx, dy = (y - cy) / ry;
    const d2 = dx * dx + dy * dy;
    if (d2 >= 1.0) {
      if (soft || hard < 1) return 0;
      // one-pixel soft rim so edges are smooth, never stepped ("not subject to the serrated look")
      const d = Math.sqrt(d2), rim = 1 / Math.max(1, rx);
      if (d > 1 + rim) return 0;
      return a * (1 + rim - d) / rim * protect(x, y);
    }
    // full strength out to `hard` of the radius, then the air brush's curve down to nothing at the edge
    // (hardness 0 is exactly the air brush's own (1 - d²)² fall-off)
    let f = 1;
    if (hard < 1) { const d = Math.sqrt(d2), t = d <= hard ? 0 : (d - hard) / (1 - hard), u = 1 - t * t; f = u * u; }
    if (chalk) {
      // light pressure only catches the peaks of the grain, heavy pressure fills it in
      const lift = 1 - Math.min(1, pressure) * S.chalkGrain * 1.4;
      f *= Math.max(0, Math.min(1, (grainAt(x, y, st.w) - lift) * 5));
    }
    return a * f * protect(x, y);
  };
  if (target === 'stencil' && sten) {
    const x0 = Math.max(0, Math.floor(cx - rx - 1)), x1 = Math.min(st.w - 1, Math.ceil(cx + rx + 1));
    const y0 = Math.max(0, Math.floor(cy - ry - 1)), y1 = Math.min(st.h - 1, Math.ceil(cy + ry + 1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const c = cover(x, y);
      if (c > 0) { const i = y * st.w + x; sten[i] = b.erase ? Math.round(sten[i] * (1 - c)) : Math.min(255, Math.round(sten[i] + (255 - sten[i]) * c)); }
    }
    return;
  }
  if (b.erase) { st.reveal(b.erase, cx - rx - 1, cy - ry - 1, cx + rx + 1, cy + ry + 1, cover); return; }
  st.blend(cx - rx - 1, cy - ry - 1, cx + rx + 1, cy + ry + 1, b.colour, mix, S.washLuma, cover);
}

/** Lays dabs along a stroke as the pen moves; the airbrush also keeps spraying while held still. */
export class Stroke {
  private last: { x: number; y: number; p: number } | null = null;
  private carry = 0;
  private timer = 0;
  constructor(private paint: (x: number, y: number, p: number) => void, private b: BrushState) {}
  start(x: number, y: number, p: number) {
    this.last = { x, y, p }; this.paint(x, y, p);
    if (this.b.style === 'airbrush') {
      this.timer = window.setInterval(() => { if (this.last) this.paint(this.last.x, this.last.y, this.last.p); }, 1000 / S.airbrushRate);
    }
  }
  move(x: number, y: number, p: number) {
    if (!this.last) return;
    const l = this.last;
    const step = Math.max(0.5, this.b.size * (this.b.style === 'airbrush' ? 0.1 : S.paintSpacing));
    const dx = (x - l.x) * PA, dy = y - l.y;       // measured on screen, not in stored pixels
    const dist = Math.hypot(dx, dy);
    let t = step - this.carry;
    while (t <= dist) {
      const f = t / dist;
      this.paint(l.x + (x - l.x) * f, l.y + (y - l.y) * f, l.p + (p - l.p) * f);
      t += step;
    }
    this.carry = dist - (t - step);
    this.last = { x, y, p };
  }
  end() { window.clearInterval(this.timer); this.last = null; }
}
