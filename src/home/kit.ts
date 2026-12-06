// HOME COMPUTER tab: the Game Kit. One kit is one game's 2D art: one machine and screen mode and one shared palette
// for everything in it (so it all looks like the same game), and folders you make from presets (terrain, items,
// characters with a pose checklist, pick-ups, items with states ...). Each item is an ordinary project. The kit is
// kept in this computer's app storage and can be saved as one .fkickit file. Interface only: an item draws and exports
// exactly as it would on its own.
import { Mode, modeById, defaultRegisters } from './machines';
import { Project, Tag, newProject, blankFrame } from './picture';
import { projectJson, readProjectJson } from './export';

export type Kind = 'anim' | 'states' | 'tiles' | 'screen';
/** A preset: what a new item in the folder starts as. Loops are made in order, each `count` frames long. */
export interface Preset {
  id: string; name: string; help: string; kind: Kind;
  w: number; h: number; dirs: number;
  loops: { name: string; count: number; mode: Tag['mode'] }[];
  /** tile sets: how many tiles and the map size */
  tiles?: number; map?: [number, number];
}
export interface KitItem { name: string; project: Project }
export interface KitFolder { name: string; preset: Preset; items: KitItem[] }
export interface Kit {
  format: 'molkefkic-kit'; version: 1; name: string; modeId: string; regs: number[];
  /** Unity: how many machine pixels make one Unity unit, and whether pixels keep their true shape */
  ppu: number; seen: boolean;
  folders: KitFolder[];
  /** presets made in this kit (kept with it) */
  presets: Preset[];
}

const L = (name: string, count: number, mode: Tag['mode'] = 'loop') => ({ name, count, mode });
/** The built-in presets (MolkeFKIC, 3 Dec 2026). Every list can be changed per item, and any item saved as a new preset. */
export const PRESETS: Preset[] = [
  { id: 'terrain', name: 'Landscapes and terrain', help: 'A tile set and a map built from it: grass, roads, water, walls.', kind: 'tiles', w: 16, h: 16, dirs: 1, loops: [], tiles: 16, map: [20, 12] },
  { id: 'screens', name: 'Screens and backgrounds', help: 'A whole screen: title pages, backdrops, interfaces, in-game TV and computer screens.', kind: 'screen', w: 0, h: 0, dirs: 1, loops: [L('Still', 1, 'once')] },
  { id: 'static', name: 'Static items', help: 'Things that never move: furniture, signs, crates, props.', kind: 'anim', w: 32, h: 32, dirs: 1, loops: [L('Still', 1, 'once')] },
  { id: 'animated', name: 'Animated items', help: 'Things that move on the spot: flames, torches, trees and grass in the wind, flags, water.', kind: 'anim', w: 32, h: 32, dirs: 1, loops: [L('Loop', 6)] },
  { id: 'moving', name: 'Moving items', help: 'Things that travel: cars, rockets, meteors, projectiles. Pick 1, 4 or 8 directions.', kind: 'anim', w: 32, h: 32, dirs: 8, loops: [L('Move', 2)] },
  { id: 'character-side', name: 'Player characters (side view)', help: 'A full pose set seen from the side, facing right (Unity flips it for left). Tick each pose when it is finished.', kind: 'anim', w: 32, h: 32, dirs: 1,
    loops: [L('Idle', 4), L('Walk', 6), L('Run', 6), L('Jump', 2, 'once'), L('Fall', 2), L('Land', 2, 'once'), L('Crouch', 2, 'once'), L('Use', 3, 'once'), L('Pick up', 3, 'once'), L('Attack', 4, 'once'), L('Hurt', 2, 'once'), L('Die', 6, 'once'), L('Talk', 2)] },
  { id: 'character-top', name: 'Player characters (top-down, 8 directions)', help: 'A pose set seen from above in 8 directions (RTS and top-down games). Tick each pose when every direction is finished.', kind: 'anim', w: 24, h: 24, dirs: 8,
    loops: [L('Idle', 2), L('Walk', 4), L('Run', 4), L('Use', 3, 'once'), L('Pick up', 3, 'once'), L('Attack', 4, 'once'), L('Hurt', 2, 'once'), L('Die', 6, 'once'), L('Talk', 2)] },
  { id: 'pickup', name: 'Pick-ups', help: 'Special things to collect: the item with an idle shine, and an inventory icon.', kind: 'anim', w: 16, h: 16, dirs: 1, loops: [L('Idle shine', 6), L('Icon', 1, 'once')] },
  { id: 'states', name: 'Items with states', help: 'One item in several states (full bottle, half, empty; door open, shut). Every state is the same size and pivot, so swapping never jumps.', kind: 'states', w: 32, h: 32, dirs: 1,
    loops: [L('Full', 1, 'once'), L('Half', 1, 'once'), L('Empty', 1, 'once')] },
];

/** A project for a new item in a folder: the kit's mode and palette, the preset's size, directions and loops. */
export function newItem(kit: Kit, preset: Preset, name: string): Project {
  const mo = modeById(kit.modeId);
  if (preset.kind === 'screen') { const p = newProject(mo, 'screen', mo.w, mo.h, kit.regs.slice()); p.name = name; return p; }
  if (preset.kind === 'tiles') {
    const p = newProject(mo, 'tiles', Math.min(preset.w, mo.w), Math.min(preset.h, mo.h), kit.regs.slice());
    p.name = name; p.transparent0 = false; p.frames = Array.from({ length: preset.tiles ?? 16 }, () => blankFrame(p, mo));
    const [mw, mh] = preset.map ?? [20, 12]; p.map = { w: mw, h: mh, tiles: new Array(mw * mh).fill(-1) };
    return p;
  }
  const p = newProject(mo, 'unit', Math.min(preset.w, mo.w), Math.min(preset.h, mo.h), kit.regs.slice());
  p.name = name; p.dirs = preset.dirs; p.hold = 6;
  const per = Math.max(1, preset.loops.reduce((s, l) => s + l.count, 0));
  p.frames = Array.from({ length: per * Math.max(1, preset.dirs) }, () => blankFrame(p, mo));
  let at = 0; p.tags = preset.loops.map((l) => { const t: Tag = { name: l.name, from: at, to: at + l.count - 1, mode: l.mode, done: false }; at += l.count; return t; });
  p.points = [{ name: 'Pivot', box: false, at: p.frames.map(() => null) }];
  return p;
}
/** A preset from an item as it is now (its size, directions and loops). */
export function presetFrom(p: Project, name: string, kind: Kind): Preset {
  return { id: 'own-' + Date.now().toString(36), name, help: 'Your own preset.', kind, w: p.w, h: p.h, dirs: p.make === 'unit' ? p.dirs : 1,
    loops: (p.tags ?? []).map((t) => ({ name: t.name, count: t.to - t.from + 1, mode: t.mode })),
    ...(p.make === 'tiles' ? { tiles: p.frames.length, map: p.map ? [p.map.w, p.map.h] as [number, number] : undefined } : {}) };
}
export function newKit(mo: Mode, name: string): Kit {
  return { format: 'molkefkic-kit', version: 1, name, modeId: mo.id, regs: defaultRegisters(mo), ppu: 16, seen: false, folders: [], presets: [] };
}
/** How finished an item is: ticked loops out of all loops (tile sets and screens: 1 when anything is drawn). */
export function progress(p: Project): [number, number] {
  if (!p.tags?.length) return [p.frames.some((f) => f.px.some((v) => v !== 0) || !!f.ham) ? 1 : 0, 1];
  return [p.tags.filter((t) => t.done).length, p.tags.length];
}

// ---------- Unity-safe names ----------
/** A name Unity and C# are happy with: letters, digits and underscores, words joined in capitals (PascalCase), never
 *  starting with a digit. "pick up" -> PickUp, "2nd floor!" -> _2ndFloor. */
export function unityName(s: string, fallback = 'Item'): string {
  const words = s.normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^A-Za-z0-9]+/).filter(Boolean);
  let n = words.map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  if (!n) n = fallback;
  if (/^[0-9]/.test(n)) n = '_' + n;
  return n.slice(0, 60);
}
/** Make every name in a list unique (adds 2, 3 ... to repeats), case-insensitively as Windows file names are. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => { const k = n.toLowerCase(); const c = (seen.get(k) ?? 0) + 1; seen.set(k, c); return c === 1 ? n : `${n}${c}`; });
}

// ---------- keeping it ----------
export function kitJson(k: Kit): string {
  return JSON.stringify({ ...k, folders: k.folders.map((f) => ({ ...f, items: f.items.map((i) => ({ name: i.name, project: JSON.parse(projectJson(i.project)) })) })) });
}
export function readKitJson(text: string): Kit {
  const j = JSON.parse(text);
  if (j.format !== 'molkefkic-kit') throw new Error('That is not a MolkeFKIC game kit.');
  j.folders = j.folders.map((f: { name: string; preset: Preset; items: { name: string; project: unknown }[] }) => ({ ...f, items: f.items.map((i) => ({ name: i.name, project: readProjectJson(JSON.stringify(i.project)) })) }));
  j.presets ??= []; j.ppu ??= 16; j.seen ??= false;
  return j as Kit;
}
function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('fkic-home', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kit'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
export async function storeKit(k: Kit | null) {
  const d = await db();
  await new Promise<void>((res, rej) => { const t = d.transaction('kit', 'readwrite'); const s = t.objectStore('kit'); if (k) s.put(kitJson(k), 'current'); else s.delete('current'); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}
export async function loadKit(): Promise<Kit | null> {
  try {
    const d = await db();
    const j = await new Promise<string | undefined>((res, rej) => { const r = d.transaction('kit', 'readonly').objectStore('kit').get('current'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    return j ? readKitJson(j) : null;
  } catch { return null; }
}
