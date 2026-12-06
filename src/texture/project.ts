// TEXTURE tab: saving and opening your work. A ".texset" file is plain JSON: the set's settings, its layers, and each
// painted 64 x 64 tile (empty tiles are not stored). The tab also keeps the work in the app's own storage between
// sessions (IndexedDB), so closing the app never loses a painting.
import { Plane, Arr } from './plane';
import { TextureSet, SetGroup, Layer, MapId, bumpIds, releaseLayer, newGroup } from './set';

const b64 = (a: Arr) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string, bits: 8 | 16): Arr => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return bits === 8 ? new Uint8ClampedArray(u.buffer) : new Uint16Array(u.buffer); };

interface PlaneJ { c: number; bits: 8 | 16; t: [number, string][] }
const planeJ = (p: Plane): PlaneJ => ({ c: p.c, bits: p.bits, t: p.tiles.flatMap((t, i) => t ? [[i, b64(t)] as [number, string]] : []) });
const planeOf = (j: PlaneJ, w: number, h: number): Plane => { const p = new Plane(w, h, j.c, j.bits); for (const [i, s] of j.t) p.tiles[i] = unb64(s, j.bits); return p; };

const setBody = (s: TextureSet) => ({
  set: { ...s, layers: undefined },
  layers: s.layers.map((L) => ({ ...L, maps: Object.fromEntries(Object.entries(L.maps).map(([k, p]) => [k, planeJ(p!)])), mask: L.mask ? planeJ(L.mask) : null })),
});
export function setJson(s: TextureSet): string {
  return JSON.stringify({ format: 'molkefkic-texset', version: 1, ...setBody(s) });
}
/** One model's slots in one file. A group of one is saved as a plain set, so older versions still open it. */
export function groupJson(g: SetGroup): string {
  return g.sets.length === 1 ? setJson(g.sets[0]) : JSON.stringify({ format: 'molkefkic-texsets', version: 1, active: g.active, sets: g.sets.map(setBody) });
}
/** Open either file kind. An old single-set file becomes a group of one. */
export function readGroupJson(text: string): SetGroup {
  const j = JSON.parse(text);
  if (j.format === 'molkefkic-texsets' && Array.isArray(j.sets) && j.sets.length) {
    const sets = (j.sets as Body[]).map(readBody);
    return { sets, active: Number.isInteger(j.active) && j.active >= 0 && j.active < sets.length ? j.active : 0 };
  }
  if (j.format !== 'molkefkic-texset') throw new Error('That is not a MolkeFKIC texture set (.texset).');
  return newGroup(readBody(j));
}
type Body = { set: TextureSet; layers: (Omit<Layer, 'maps' | 'mask'> & { maps: Record<string, PlaneJ>; mask: PlaneJ | null })[] };
/** Opens one set. Given a slot file, it opens the slot that was open when it was saved. */
export function readSetJson(text: string): TextureSet { const g = readGroupJson(text); return g.sets[g.active]; }
function readBody(j: Body): TextureSet {
  const s = j.set as TextureSet;
  s.layers = j.layers.map((L) => {
    bumpIds(L.id);
    const maps: Layer['maps'] = {};
    for (const [k, p] of Object.entries(L.maps)) maps[k as MapId] = planeOf(p, s.w, s.h);
    return { ...L, maps, mask: L.mask ? planeOf(L.mask, s.w, s.h) : null };
  });
  // Files from before the Painted/Materials switch have no workflow. A bad value is dropped, and a padlock
  // left by the Painted view in a set that is not in it is given back.
  if (s.workflow !== 'painted' && s.workflow !== 'materials') delete s.workflow;
  if (s.workflow !== 'painted') for (const L of s.layers) if (L.readOnly) releaseLayer(L);
  return s;
}

function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('fkic-texture', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('work'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
export async function storeWork(key: string, v: string | Blob | null) {
  const d = await db();
  await new Promise<void>((res, rej) => { const t = d.transaction('work', 'readwrite'); const s = t.objectStore('work'); if (v === null) s.delete(key); else s.put(v, key); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}
export async function loadWork<T = string>(key: string): Promise<T | null> {
  try {
    const d = await db();
    return await new Promise<T | null>((res, rej) => { const r = d.transaction('work', 'readonly').objectStore('work').get(key); r.onsuccess = () => res((r.result as T) ?? null); r.onerror = () => rej(r.error); });
  } catch { return null; }
}
