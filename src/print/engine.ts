// PRINT LAB: one entry point for every process. Settings in, finished sheet out (linear light, reflectance).
// The defaults below are what the tab starts on; presets.ts holds the period recipes.
import { Img } from './image';
import { photoPrint, PhotoSettings, Ageing, printSizeMm } from './film';
import { instantPrint, InstantSettings, instantSizeMm } from './instant';
import { pressPrint, PressSettings, defaultGain, pressSizeMm } from './press';
import { photocopy, CopySettings, fax, FaxSettings, copySizeMm, faxSizeMm } from './office';
import { wear, Wear, NO_WEAR } from './wear';
import { num, vals } from './spec';

export type Process = 'photo' | 'instant' | 'press' | 'copy' | 'fax';
export const PROCESSES: { id: Process; label: string; help: string }[] = [
  { id: 'photo', label: '35mm print', help: 'A 35 mm negative from a disposable, compact or SLR camera, printed at the chemist\'s minilab.' },
  { id: 'instant', label: 'Instant', help: 'An instant picture: integral instant film in its white frame.' },
  { id: 'press', label: 'Press', help: 'Newspaper, magazine, offset poster or screen-printed poster: halftone dots at the real ruling.' },
  { id: 'copy', label: 'Photocopy', help: 'An analogue office photocopier, a copy of a copy of a copy if you like.' },
  { id: 'fax', label: 'Fax', help: 'A Group 3 fax: black or white dots at the T.4 resolution, printed on thermal paper.' },
];

export interface PrintSettings {
  process: Process;
  seed: number;
  dpi: number;
  age: Ageing;
  wear: Wear;
  photo: PhotoSettings;
  instant: InstantSettings;
  press: PressSettings;
  copy: CopySettings;
  fax: FaxSettings;
}

export function defaults(): PrintSettings {
  return {
    process: 'photo', seed: 1, dpi: 300,
    age: { years: 0, storage: 'album' },
    wear: { ...NO_WEAR },
    photo: { camera: 'compact', stock: 'kg200', exposure: 0, flash: false, size: '6x4', surface: 'F', border: 0,
      correction: num('P.lab.correction'), density: 0, cyan: 0, magenta: 0, yellow: 0, grain: 1, lens: 1,
      date: false, dateText: "'94 7 12", dust: 0, negative: false,
      format: '135', light: 'daylight', push: 0, expired: 0, crossProcess: false, filter: 'none', bwPaper: 'colour', grade: 2, slidePrint: 'ilfochrome' },
    instant: { film: '600', exposure: 0, lightenDarken: 0, tempC: vals<{ dev_temp_c: number }>('P.inst.600').dev_temp_c, developed: 1, chemistry: 0, frameShade: 0 },
    press: { kind: 'newspaper', colour: false, lpi: num('P.ht.news_lpi'), dot: 'round', gain: defaultGain('newspaper'), compensate: 0.5,
      register: num('P.ht.register'), ink: 1, widthMm: 120, margin: 4, showThrough: 0, gcr: 0.6, spots: ['#1a1a1a', '#c8102e'] },
    copy: { generations: 1, darkness: 0, contrast: 1, electrode: true, toner: 0.3, streaks: 0, skew: 0.4, widthMm: 180, margin: 10 },
    fax: { fine: false, photo: false, threshold: 0, paper: 'white', header: "DEC 02 '93 14:32 FROM: THE PUB P.01", errors: 0, years: 0, widthMm: 190 },
  };
}

/** Fill gaps in saved or preset settings from the defaults (so old saves keep working). */
export function merge(base: PrintSettings, x: unknown): PrintSettings {
  if (!x || typeof x !== 'object') return base;
  const o = x as Record<string, unknown>, out = { ...base } as Record<string, unknown>;
  for (const k of Object.keys(base)) {
    const b = (base as unknown as Record<string, unknown>)[k];
    if (!(k in o)) continue;
    if (b && typeof b === 'object' && !Array.isArray(b)) out[k] = { ...b, ...(o[k] as object) };
    else out[k] = o[k];
  }
  return out as unknown as PrintSettings;
}

/** The size of the finished sheet in millimetres, for the size read-out and the pixel count. */
export function sheetMm(s: PrintSettings, aspect: number): [number, number] {
  switch (s.process) {
    case 'photo': { const [w, h] = printSizeMm(s.photo.size); return aspect >= 1 ? [w, h] : [h, w]; }
    case 'instant': return instantSizeMm(s.instant.film);
    case 'press': return pressSizeMm(s.press, aspect);
    case 'copy': return copySizeMm(s.copy, aspect);
    case 'fax': return faxSizeMm(s.fax, aspect);
  }
}

/** The paper's own colour, for wear that rubs down to bare paper. */
function paperColour(s: PrintSettings): number[] {
  if (s.process === 'fax') return vals<{ papers: Record<string, number[]> }>('P.fax.thermal').papers[s.fax.paper];
  if (s.process === 'press') { const i = vals<Record<string, { paper: number[] }>>('P.ht.inks'); return (s.press.kind === 'newspaper' ? i.news : s.press.kind === 'magazine' ? i.coated : i.uncoated).paper; }
  if (s.process === 'copy') { const p = num('P.copy.paper'); return [p, p, p]; }
  return [0.88, 0.88, 0.87];
}

export interface Result { img: Img; notes: string[]; mm: [number, number] }

/** Render. `src` is a linear-light picture (0.18 = mid grey). */
export function render(src: Img, s: PrintSettings): Result {
  const aspect = src.w / src.h;
  let r: { img: Img; notes: string[] };
  switch (s.process) {
    case 'photo': r = photoPrint(src, s.photo, s.age, s.dpi, s.seed, aspect >= 1); break;
    case 'instant': r = instantPrint(src, s.instant, s.age, s.dpi, s.seed); break;
    case 'press': r = pressPrint(src, s.press, s.age.years, s.dpi, s.seed); break;
    case 'copy': r = photocopy(src, s.copy, s.dpi, s.seed); break;
    case 'fax': r = fax(src, { ...s.fax, years: s.fax.years || s.age.years }, s.dpi, s.seed); break;
  }
  wear(r.img, s.wear, s.dpi, s.seed, paperColour(s));
  return { ...r, mm: sheetMm(s, aspect) };
}

/** Keep the pixel count sane: the dpi that keeps the long side at or under `maxPx`. */
export function safeDpi(s: PrintSettings, aspect: number, maxPx = 6000): number {
  const [w, h] = sheetMm(s, aspect), long = Math.max(w, h) / 25.4;
  return Math.min(s.dpi, Math.floor(maxPx / long));
}
