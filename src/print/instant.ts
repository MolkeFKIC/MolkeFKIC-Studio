// PRINT LAB: instant pictures (Polaroid-type integral film). The frame, the image area and the film speed come from
// the data sheet; the tone curve, temperature casts and development are labelled stand-ins (spec P.inst.tone).
import { Img, blank, blurPlane, noisePlane, resize, cropTo, rng, clamp01 } from './image';
import { vals } from './spec';
import { ageDyes, Ageing } from './film';

export type InstantFilm = '600' | 'sx70' | 'spectra' | 'captiva';
export interface InstantSettings {
  film: InstantFilm;
  exposure: number;      // stops from correct (the scene)
  lightenDarken: number; // the camera's wheel, in marks (+ = lighter)
  tempC: number;         // temperature while it developed
  developed: number;     // 0.2..1: how far the picture has come up (1 = the full 10 minutes)
  chemistry: number;     // uneven spread of the reagent at the edges (art control)
  frameShade: number;    // 0..1 the white plastic frame's grime (art control)
}

interface FilmRow { iso: number; frame: [number, number]; image: [number, number] }
const FILM_ID: Record<InstantFilm, string> = { '600': 'P.inst.600', sx70: 'P.inst.sx70', spectra: 'P.inst.spectra', captiva: 'P.inst.captiva' };
const filmRow = (f: InstantFilm) => vals<FilmRow>(FILM_ID[f] ?? 'P.inst.600');

export function instantSizeMm(f: InstantFilm): [number, number] { return filmRow(f).frame; }

export function instantPrint(src: Img, s: InstantSettings, age: Ageing, dpi: number, seed: number) {
  const notes: string[] = [];
  const R = rng(seed);
  const row = filmRow(s.film);
  const [fwMm, fhMm] = row.frame, [iwMm, ihMm] = row.image;
  const b = vals<{ side: number; top: number }>('P.inst.borders');
  const W = Math.round((fwMm / 25.4) * dpi), H = Math.round((fhMm / 25.4) * dpi), mm = fwMm / W;
  const iw = Math.round(iwMm / mm), ih = Math.round(ihMm / mm);
  const ox = Math.round(((fwMm - iwMm) / 2) / mm), oy = Math.round(Math.min(b.top, fhMm - ihMm) / mm);
  notes.push(`${s.film} film: frame ${fwMm} x ${fhMm} mm, picture ${iwMm} x ${ihMm} mm, ISO ${row.iso}.`);

  const tone = vals<{ gamma: number; dmax: number; dmin: number; shadow_cast: number[]; highlight_cast: number[]; per_c: { density: number; warmth: number; gamma: number } }>('P.inst.tone');
  const ld = vals<{ step: number }>('P.inst.lighten_darken');
  const dt = s.tempC - 21;
  const gamma = Math.max(0.6, tone.gamma + tone.per_c.gamma * dt);
  const dShift = tone.per_c.density * dt, warmth = tone.per_c.warmth * dt;
  const ev = s.exposure + s.lightenDarken * ld.step;
  const img = resize(cropTo(src, iw / ih), iw, ih);
  for (const p of [img.r, img.g, img.b]) blurPlane(p, iw, ih, Math.max(0.5, 0.06 / mm)); // a simple plastic lens
  const span = tone.dmax - tone.dmin, k = (4 * gamma) / span, mid = 0.745;
  const x0 = -Math.log(span / (mid - tone.dmin) - 1) / k; // a positive: more light, less dye
  const dev = clamp01(s.developed);
  const grain = noisePlane(iw, ih, R, 0.8);
  const pd = [new Float32Array(W * H), new Float32Array(W * H), new Float32Array(W * H)];
  const frameD = 0.05 + s.frameShade * 0.12;
  for (const p of pd) p.fill(frameD);
  // chemistry: the reagent is spread from the wide end; thin or thick at the edges makes marks there
  const chem = new Float32Array(iw * ih);
  if (s.chemistry > 0) {
    const nz = noisePlane(iw, ih, R, 6);
    for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
      const e = Math.min(x, iw - 1 - x, y, ih - 1 - y) * mm;
      chem[y * iw + x] = s.chemistry * Math.exp(-e / 2.5) * (0.5 + 0.5 * nz[y * iw + x]);
    }
  }
  const scale = Math.pow(2, ev);
  for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
    const i = y * iw + x, o = (y + oy) * W + x + ox;
    const e = [img.r[i], img.g[i], img.b[i]];
    for (let c = 0; c < 3; c++) {
      const xl = Math.log10(Math.max(1e-6, e[c] * scale) / 0.18);
      // centred so 18 % grey lands at density 0.745 (the same form as the paper curve)
      let d = tone.dmin + span / (1 + Math.exp(k * (xl - x0)));
      const t = (d - tone.dmin) / span;
      d += tone.shadow_cast[c] * t + tone.highlight_cast[c] * (1 - t) + dShift + (c === 2 ? warmth : c === 0 ? -warmth : 0);
      d += grain[i] * 0.012;
      // still developing: the dyes haven't all arrived, and the early picture is blue-green
      d = tone.dmin + (d - tone.dmin) * Math.pow(dev, c === 0 ? 1.3 : c === 1 ? 1.0 : 0.8);
      d += chem[i] * (c === 1 ? 0.25 : c === 0 ? 0.35 : 0.1);
      pd[c][o] = Math.max(0, d);
    }
  }
  ageDyes(pd, tone.dmin, age, 'polaroid', notes);
  const out = blank(W, H);
  for (let i = 0; i < W * H; i++) { out.r[i] = Math.pow(10, -pd[0][i]); out.g[i] = Math.pow(10, -pd[1][i]); out.b[i] = Math.pow(10, -pd[2][i]); }
  return { img: out, notes };
}
