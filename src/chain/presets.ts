// TV Chain look presets: MolkeFKIC's own named looks (every control of one path), kept in the app and shareable as a
// small .tvlook.json file. This is the app's own format. The Unity look file (look-file.schema.json) is a separate
// thing, written from a fitted look in M5.
import { ChainSettings, Path, defaults, merge } from './settings';
import { SpecTable } from './spec';

export interface Preset { name: string; path: Path; settings: ChainSettings; saved: string }
export interface PresetFile { format: 'molkefkic-tvchain-look'; version: 1; specVersion: string | number; name: string; path: Path; saved: string; settings: ChainSettings }

const KEY = 'fkic.chain.presets';

export function loadPresets(): Preset[] {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(a) ? a.filter((p) => p && typeof p.name === 'string' && (p.path === 'studio' || p.path === 'home')) : [];
  } catch { return []; }
}

export function storePresets(list: Preset[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage full or blocked: presets last this session only */ }
}

/** Add or replace (same name) a preset; the list stays in name order. */
export function putPreset(list: Preset[], p: Preset): Preset[] {
  const out = list.filter((x) => x.name.toLowerCase() !== p.name.toLowerCase()).concat(p);
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** The settings to use for a preset: the spec's defaults for its path, with the preset's values on top (so a preset
 *  saved by an older version still gets any new controls at their spec values). */
export const presetSettings = (s: SpecTable, p: { path: Path; settings: unknown }): ChainSettings => ({ ...merge(defaults(s, p.path), p.settings), path: p.path });

export function toFile(p: Preset, s: SpecTable): Uint8Array {
  const f: PresetFile = { format: 'molkefkic-tvchain-look', version: 1, specVersion: s.spec.version, name: p.name, path: p.path, saved: p.saved, settings: p.settings };
  return new TextEncoder().encode(JSON.stringify(f, null, 1));
}

export function fromFile(bytes: Uint8Array, fallbackName: string): Preset {
  let f: Partial<PresetFile>;
  try { f = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error('That file is not a TV Chain look (it is not JSON).'); }
  if (f.format !== 'molkefkic-tvchain-look') {
    if ((f as { format?: string }).format === 'unity-look-file') throw new Error('That is a Unity look file. The TV Chain can\'t read those yet (it writes them in a later stage).');
    throw new Error('That file is not a TV Chain look.');
  }
  if (f.version !== 1) throw new Error(`That look file is version ${f.version}; this app reads version 1.`);
  if (f.path !== 'studio' && f.path !== 'home') throw new Error('That look file does not say Studio master or Home TV.');
  return { name: cleanName(f.name || fallbackName), path: f.path, settings: f.settings as ChainSettings, saved: f.saved || new Date().toISOString() };
}

export const cleanName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

/** The spec's sample looks that the front of the chain can make now (tape, look b's Betacam, comes in M4). Read-only
 *  in the app: picking one loads it; saving under a new name keeps your own copy. */
export function sampleLooks(s: SpecTable): Preset[] {
  const now = '2026-12-01T00:00:00Z';
  const a = defaults(s, 'home'); // the defaults are look a
  const b = defaults(s, 'home');
  Object.assign(b, { year: 1987 });
  Object.assign(b.C, { pickup: 'tube', lag: 'biased', highlight: 'none' });
  Object.assign(b.D, { knee: false, clip: s.num('D.white_clip'), hDetail: 0.5 });
  Object.assign(b.I, { format: 'betacamSP', generations: 3 }); // look b: 1/2-inch metal SP, 3 generations
  const c = defaults(s, 'home');
  Object.assign(c, { year: 1990, origin: 'film' });
  Object.assign(c.I, { format: 'betacamSP', generations: 3 });
  // d: a UK channel over a rural deflector (look d: every RF number a stand-in)
  const d = defaults(s, 'home');
  Object.assign(d, { year: 1993 });
  Object.assign(d.I, { format: 'betacamSP', generations: 3 });
  d.K.deflector = true;
  // e: look a recorded off air on a home recorder at LP and played back
  const e = defaults(s, 'home');
  e.on.N = true; e.N.speed = 'LP';
  return [
    { name: 'Sample a: 1995 sitcom studio, CCD, off air', path: 'home', settings: a, saved: now },
    { name: 'Sample b: 1987 studio, tube cameras, off air', path: 'home', settings: b, saved: now },
    { name: 'Sample c: 1990 16mm insert, telecine, off air', path: 'home', settings: c, saved: now },
    { name: 'Sample d: UK channel via a rural deflector', path: 'home', settings: d, saved: now },
    { name: 'Sample e: off-air home recording, LP', path: 'home', settings: e, saved: now },
  ];
}
