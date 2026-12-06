// TV Chain Era lock: which cameras, film stocks, telecines and features existed in a given year, from the spec's
// availability windows (docs/tv-chain-spec.json `era`, report section 4). With the lock on, the app won't offer
// anything that didn't exist yet (or had gone) in the chosen year.
import { ChainSettings, Stock, Machine, Pickup, TapeFormat } from './settings';
import { FORMATS } from './tape';

export interface Window { from?: number; to?: number; why: string }

/** Every era-dependent choice. Years are inclusive. */
export const ERA = {
  pickup: {
    tube: { to: 1995, why: '3-tube studio cameras: in use before 1985, still bought in 1989' },
    ccd: { from: 1990, why: 'first CCD studio cameras: BBC TC1, Christmas 1990' },
  } as Record<Pickup, Window>,
  stock: {
    '7291': { from: 1983, to: 1989, why: '100T, 1983-1989' },
    '7294': { from: 1983, to: 1986, why: '320T, 1983-1986' },
    '7292': { from: 1986, to: 1992, why: '320T T-grain, 1986-1992' },
    '7297': { from: 1986, to: 1997, why: '250D, 1986-1997' },
    '7248': { from: 1989, why: '100T fine grain, from 1989' },
    '7245': { from: 1989, why: '50D, from 1989' },
    '7296': { from: 1990, why: '500T, from 1990' },
    '7293': { from: 1992, why: '200T, from 1992' },
    '7298': { from: 1994, why: '500T, from 1994' },
    '7287': { from: 1994, to: 1996, why: '200T, 1994-1996' },
  } as Record<Stock, Window>,
  machine: {
    fs1975: { from: 1975, why: 'flying-spot telecine, analogue (1975 type)' },
    fs1987: { from: 1987, why: 'flying-spot with digital 4:2:2 output, from 1987' },
    fs1989: { from: 1989, why: 'flying-spot, digital 4:2:2, from 1989' },
    fs1993: { from: 1993, why: 'flying-spot, digital 4:4:4, from 1993' },
    ccd1979: { from: 1979, to: 1989, why: 'CCD line-array telecine, made 1979-1989' },
    ccd1989: { from: 1989, why: 'CCD line-array telecine, from 1989' },
    ccd1993: { from: 1993, why: 'CCD line-array telecine, from 1993' },
  } as Record<Machine, Window>,
  feature: {
    dbc: { from: 1987, why: 'tube highlight handling (dynamic beam control), 1987' },
    weaveCorrection: { from: 1987, why: 'electronic weave correction, patented 1987' },
    grainReduction: { from: 1983, why: 'telecine grain reducer, from 1983' },
    vhs: { from: 1985, why: 'PAL home VHS in use by 1985' },
    deflector: { from: 1991, why: 'rural deflectors: Dáil debate 1991' },
  } as Record<string, Window>,
  format: FORMATS as Record<TapeFormat, Window>,
};

export const STOCKS: [Stock, string, number][] = [
  // [stock, label, EI (tungsten)]; 7291's EI isn't in the spec: 100 is its name (100T)
  ['7291', '100T (1983 type)', 100], ['7294', '320T (1983 type)', 320], ['7292', '320T T-grain (1986)', 320],
  ['7297', '250D daylight (1986)', 250], ['7248', '100T fine grain (1989)', 100], ['7245', '50D daylight (1989)', 50],
  ['7296', '500T (1990)', 500], ['7293', '200T (1992)', 200], ['7298', '500T (1994)', 500], ['7287', '200T (1994)', 200],
];
export const MACHINES: [Machine, string][] = [
  ['fs1975', 'Flying-spot, analogue (1975 type)'], ['fs1987', 'Flying-spot, digital 4:2:2 (1987)'],
  ['fs1989', 'Flying-spot, digital 4:2:2 (1989)'], ['fs1993', 'Flying-spot, digital 4:4:4 (1993)'],
  ['ccd1979', 'CCD line array (1979-1989)'], ['ccd1989', 'CCD line array (1989)'], ['ccd1993', 'CCD line array (1993)'],
];

export const inEra = (w: Window, year: number) => (w.from === undefined || year >= w.from) && (w.to === undefined || year <= w.to);
export const eraText = (w: Window) => w.from && w.to ? `${w.from}-${w.to}` : w.from ? `from ${w.from}` : w.to ? `to ${w.to}` : '';

/** With the lock on, move any choice that didn't exist in the year to one that did. Returns what changed. */
export function enforceEra(set: ChainSettings): string[] {
  if (!set.eraLock) return [];
  const y = set.year, out: string[] = [];
  const C = set.C, E = set.E, F = set.F;
  if (!inEra(ERA.pickup[C.pickup], y)) {
    const to: Pickup = inEra(ERA.pickup.ccd, y) ? 'ccd' : 'tube';
    out.push(`camera: ${C.pickup === 'ccd' ? 'CCD' : 'tube'} -> ${to === 'ccd' ? 'CCD' : 'tube'} (${ERA.pickup[C.pickup].why})`); C.pickup = to;
  }
  if (C.highlight === 'dbc' && !inEra(ERA.feature.dbc, y)) { C.highlight = 'none'; out.push(`tube highlight handling off (${ERA.feature.dbc.why})`); }
  if (!inEra(ERA.stock[E.stock], y)) {
    const pref: Stock[] = ['7248', '7291', '7292', '7296', '7293', '7298', '7297', '7245', '7294', '7287'];
    const to = pref.find((k) => inEra(ERA.stock[k], y));
    if (to) { out.push(`film stock ${E.stock} -> ${to} (${ERA.stock[E.stock].why})`); E.stock = to; }
  }
  if (!inEra(ERA.machine[F.machine], y)) {
    const to = (['fs1993', 'fs1989', 'fs1987', 'fs1975'] as Machine[]).find((k) => inEra(ERA.machine[k], y))!;
    out.push(`telecine -> ${MACHINES.find((m) => m[0] === to)![1]} (${ERA.machine[F.machine].why})`); F.machine = to;
  }
  if (F.weaveCorrection && !inEra(ERA.feature.weaveCorrection, y)) { F.weaveCorrection = false; out.push(`weave correction off (${ERA.feature.weaveCorrection.why})`); }
  if (F.grainReduction && !inEra(ERA.feature.grainReduction, y)) { F.grainReduction = false; out.push(`grain reducer off (${ERA.feature.grainReduction.why})`); }
  const I = set.I;
  if (!inEra(ERA.format[I.format], y)) {
    // the usual studio master of the time (the digital formats were rare in Irish studios before the 1990s)
    const to = (['digibeta', 'd3', 'betacamSP', 'betacam', 'c1', 'umaticSP', 'umatic'] as TapeFormat[]).find((k) => inEra(ERA.format[k], y))!;
    out.push(`studio tape -> ${FORMATS[to].label} (${ERA.format[I.format].why})`); I.format = to;
  }
  if (set.on.N && !inEra(ERA.feature.vhs, y)) { set.on.N = false; out.push(`home VHS off (${ERA.feature.vhs.why})`); }
  if (set.K.deflector && !inEra(ERA.feature.deflector, y)) { set.K.deflector = false; out.push(`deflector off (${ERA.feature.deflector.why})`); }
  return out;
}
