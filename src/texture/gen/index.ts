// TEXTURE generators (ticket T9): the list, the stored settings and the layer maker. No panel code in here.
import { TextureSet, Layer, MapId, mapInfo, newLayer, planeOf, nv, setWorkflow, workflowOf } from '../set';
import { GenSpec, GenSettings, GenMap, GEN_MAPS } from './types';
import { BRICKS } from './bricks';
import { LINES } from './lines';
import { TILES } from './tiles';
import { NOISE } from './clouds';
import { SCRATCHES } from './scratches';
import { DIRT } from './dirt';
import { EDGEWEAR } from './edgewear';
import { WEAVE } from './weave';

export type { GenSpec, GenSettings, GenMap };
export { GEN_MAPS };
export const GENERATORS: GenSpec[] = [BRICKS, TILES, LINES, WEAVE, NOISE, SCRATCHES, DIRT, EDGEWEAR];
export const findGenerator = (id: string) => GENERATORS.find((g) => g.id === id);

/** Fresh settings for a generator: every slider at its default, white on black, written to Colour and Height. */
export function defaultSettings(id: string): GenSettings {
  const g = findGenerator(id) ?? GENERATORS[0];
  return { v: 1, gen: g.id, seed: 1, p: Object.fromEntries(g.params.map((q) => [q.k, q.def])), invert: false, fg: [0.85, 0.85, 0.85], bg: [0.08, 0.08, 0.08], into: ['color', 'height'] };
}
/** The grey pattern, 0..1, w x h. Same settings, same pixels. */
export function renderGenerator(st: GenSettings, w: number, h: number): Float32Array {
  const g = findGenerator(st.gen);
  if (!g) throw new Error(`Unknown generator "${st.gen}"`);
  const o = g.run(w, h, fill(g, st.p), st.seed);
  if (st.invert) for (let i = 0; i < o.length; i++) o[i] = 1 - o[i];
  return o;
}
const fill = (g: GenSpec, p: Record<string, number>) => Object.fromEntries(g.params.map((q) => [q.k, Number.isFinite(p[q.k]) ? Math.min(q.max, Math.max(q.min, p[q.k])) : q.def]));

/** Settings as plain JSON text, for a smart material or a saved file. */
export const settingsToJson = (st: GenSettings) => JSON.stringify(st);
/** Read settings back. Anything unknown or out of range is dropped or clamped, and a bad generator name gives null. */
export function settingsFromJson(text: string): GenSettings | null {
  let o: Partial<GenSettings>;
  try { o = JSON.parse(text); } catch { return null; }
  const g = o && typeof o === 'object' ? findGenerator(String(o.gen)) : undefined;
  if (!g) return null;
  const d = defaultSettings(g.id), rgb = (v: unknown, def: number[]) => Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((x) => Number.isFinite(x)) ? v.slice(0, 3).map((x) => Math.min(1, Math.max(0, +x))) : def;
  const into = Array.isArray(o.into) ? GEN_MAPS.filter((m) => (o.into as string[]).includes(m)) : d.into;
  return { v: 1, gen: g.id, seed: Number.isFinite(o.seed) ? Math.max(1, Math.floor(o.seed as number)) : 1, p: fill(g, (o.p ?? {}) as Record<string, number>), invert: !!o.invert, fg: rgb(o.fg, d.fg), bg: rgb(o.bg, d.bg), into: into.length ? into : d.into };
}

/**
 * Make a paint layer from settings and put it on top of the stack. It is a material layer (`material: true`), so the
 * Painted view locks it as a picture. Maps the set does not have are skipped. Returns null when none apply.
 */
export function addGeneratorLayer(s: TextureSet, st: GenSettings, name?: string): Layer | null {
  const maps = st.into.filter((m) => s.maps.includes(m as MapId));
  if (!maps.length) return null;
  const v = renderGenerator(st, s.w, s.h), L = newLayer(s, name ?? findGenerator(st.gen)!.name);
  for (const m of maps) {
    const c = mapInfo(m).c, o = new Float32Array(s.w * s.h * c);
    if (m === 'color') for (let i = 0; i < v.length; i++) { for (let k = 0; k < 3; k++) o[i * 4 + k] = st.bg[k] + (st.fg[k] - st.bg[k]) * v[i]; o[i * 4 + 3] = 1; }
    else for (let i = 0; i < v.length; i++) { o[i * 2] = v[i]; o[i * 2 + 1] = 1; }
    planeOf(s, L, m).fromFloat(o);
  }
  L.material = true; L.ver = nv();
  s.layers.push(L);
  setWorkflow(s, workflowOf(s));
  return L;
}
