// TEXTURE tab: templates to start from. A template is a size, the maps switched on, the base colours, guides, the light
// box shape and the export settings. All editable; "Save as template" keeps your own.
import { TextureSet, MapId, newSet } from './set';
import { Bits } from './plane';
import { PresetId } from './export';

export type Shape3d = 'cube' | 'sphere' | 'plane' | 'wall' | 'cylinder' | 'model';
export interface Template {
  id: string; name: string; group: string; help: string;
  w: number; h: number; bits: Bits; maps: MapId[]; tile: TextureSet['tile'];
  base?: Partial<Record<MapId, number[]>>;
  guide?: 'grid2' | 'grid4' | 'trim' | 'decal' | 'atlas2' | 'atlas4';
  shape: Shape3d; preset: PresetId; edge: 'dilate' | 'alpha' | 'none'; filter: 'point' | 'bilinear' | 'trilinear';
  era?: string;
}
const PBR: MapId[] = ['color', 'height', 'rough', 'metal', 'ao'];
export const SIZES = [32, 64, 128, 256, 512, 1024, 2048, 4096];

export const TEMPLATES: Template[] = [
  { id: 'prop', name: 'Prop, hand-painted (your usual)', group: 'Everyday', help: 'Your 1024 UV sheet: load your FBX or UV layout, paint the colour with light painted in.', w: 1024, h: 1024, bits: 8, maps: ['color'], tile: 'none', shape: 'model', preset: 'painted', edge: 'dilate', filter: 'bilinear' },
  { id: 'prop-pbr', name: 'Prop, PBR', group: 'Everyday', help: 'Colour, height, roughness, metal and occlusion for a lit prop.', w: 1024, h: 1024, bits: 16, maps: PBR, tile: 'none', shape: 'model', preset: 'master', edge: 'dilate', filter: 'bilinear' },
  { id: 'character', name: 'Character', group: 'Everyday', help: 'A bigger sheet for a body; paint it unlit.', w: 2048, h: 2048, bits: 8, maps: ['color'], tile: 'none', shape: 'model', preset: 'painted', edge: 'dilate', filter: 'bilinear' },
  { id: 'wall', name: 'Tiling wall or floor', group: 'Tiling', help: 'Wraps round the edges as you paint. Seen on a wall in the light box.', w: 512, h: 512, bits: 8, maps: ['color'], tile: 'both', shape: 'wall', preset: 'painted', edge: 'none', filter: 'bilinear' },
  { id: 'wall-pbr', name: 'Tiling material (PBR)', group: 'Tiling', help: 'A tiling PBR material: brick, plaster, tiles, ground.', w: 1024, h: 1024, bits: 16, maps: PBR, tile: 'both', shape: 'wall', preset: 'master', edge: 'none', filter: 'bilinear' },
  { id: 'ground', name: 'Ground (grass, dirt)', group: 'Tiling', help: 'Tiling ground seen on a flat floor.', w: 512, h: 512, bits: 8, maps: ['color'], tile: 'both', shape: 'plane', preset: 'painted', edge: 'none', filter: 'bilinear',
    base: { color: [0.32, 0.36, 0.2, 1] } },
  { id: 'trim', name: 'Trim sheet', group: 'Trims and atlases', help: 'Strips that tile sideways only. The Tile & Trim bench sets the strips.', w: 1024, h: 1024, bits: 16, maps: PBR, tile: 'x', guide: 'trim', shape: 'wall', preset: 'master', edge: 'none', filter: 'bilinear' },
  { id: 'decal', name: 'Decal sheet', group: 'Trims and atlases', help: 'See-through sheet of stains, posters and cracks, alpha kept.', w: 1024, h: 1024, bits: 8, maps: ['color'], tile: 'none', guide: 'grid4', shape: 'plane', preset: 'painted', edge: 'alpha', filter: 'bilinear',
    base: { color: [0, 0, 0, 0] } },
  { id: 'atlas', name: 'Prop atlas', group: 'Trims and atlases', help: 'Several small props sharing one sheet.', w: 1024, h: 1024, bits: 8, maps: ['color'], tile: 'none', guide: 'atlas2', shape: 'cube', preset: 'painted', edge: 'dilate', filter: 'bilinear' },
  { id: 'material-photo', name: 'PBR material from a photo', group: 'Material', help: 'Opens the Material bench: drop in a photo.', w: 1024, h: 1024, bits: 16, maps: [...PBR, 'normal'], tile: 'both', shape: 'sphere', preset: 'master', edge: 'none', filter: 'bilinear' },
  { id: 'ps1-prop', name: '32-bit console prop', group: 'Retro', help: '128 x 128, 16 colours, point filtered: lock on.', w: 128, h: 128, bits: 8, maps: ['color'], tile: 'none', shape: 'model', preset: 'painted', edge: 'dilate', filter: 'point', era: 'ps1-4' },
  { id: 'ps1-wall', name: '32-bit console wall', group: 'Retro', help: '64 x 64 tiling wall in 16 colours.', w: 64, h: 64, bits: 8, maps: ['color'], tile: 'both', shape: 'wall', preset: 'painted', edge: 'none', filter: 'point', era: 'ps1-4' },
  { id: 'n64', name: '64-bit cartridge console texture', group: 'Retro', help: '32 x 32 in 16-bit colour: fits the 4 KB texture memory.', w: 32, h: 32, bits: 8, maps: ['color'], tile: 'both', shape: 'cube', preset: 'painted', edge: 'none', filter: 'bilinear', era: 'n64-16' },
  { id: 'quake', name: '90s shooter wall', group: 'Retro', help: '64 x 64 in the 3D shooter A palette; the last 32 colours glow.', w: 64, h: 64, bits: 8, maps: ['color'], tile: 'both', shape: 'wall', preset: 'painted', edge: 'none', filter: 'point', era: 'quake' },
  { id: 'doom', name: '90s shooter floor', group: 'Retro', help: '64 x 64 floor in the 3D shooter B palette.', w: 64, h: 64, bits: 8, maps: ['color'], tile: 'both', shape: 'plane', preset: 'painted', edge: 'none', filter: 'point', era: 'doom' },
  { id: 'voodoo', name: 'Late-90s 3D card era', group: 'Retro', help: '256 x 256, 16-bit dithered colour.', w: 256, h: 256, bits: 8, maps: ['color'], tile: 'both', shape: 'wall', preset: 'painted', edge: 'none', filter: 'bilinear', era: 'voodoo' },
  { id: 'ps2', name: 'Early 128-bit console environment', group: 'Retro', help: '256 x 256, 256 colours.', w: 256, h: 256, bits: 8, maps: ['color'], tile: 'both', shape: 'wall', preset: 'painted', edge: 'none', filter: 'bilinear', era: 'ps2-8' },
  { id: 'blank', name: 'Blank (choose size)', group: 'Everyday', help: 'An empty set; pick the size and maps yourself.', w: 1024, h: 1024, bits: 8, maps: ['color'], tile: 'none', shape: 'cube', preset: 'painted', edge: 'dilate', filter: 'bilinear' },
];
export const TEMPLATE_GROUPS = [...new Set(TEMPLATES.map((t) => t.group))]; // the built-in groups; "Your own" comes after them

export function fromTemplate(t: Template, o: { w?: number; h?: number; name?: string } = {}): TextureSet {
  const s = newSet({ name: o.name ?? t.name, w: o.w ?? t.w, h: o.h ?? t.h, bits: t.bits, maps: t.maps.slice(), base: t.base, tile: t.tile, template: t.id });
  if (t.era) s.era = t.era;
  return s;
}

// ---------- your own templates (kept in this computer's app storage; Export / Import to move them) ----------
const OWN_KEY = 'fkic.texture.templates';
export const OWN_GROUP = 'Your own';
const okTemplate = (t: unknown): t is Template => {
  const x = t as Template;
  return !!x && typeof x.id === 'string' && typeof x.name === 'string' && x.w >= 8 && x.w <= 8192 && x.h >= 8 && x.h <= 8192
    && (x.bits === 8 || x.bits === 16) && Array.isArray(x.maps) && x.maps.length > 0;
};
export function ownTemplates(): Template[] {
  try { const a = JSON.parse(localStorage.getItem(OWN_KEY) || '[]'); return Array.isArray(a) ? a.filter(okTemplate).map((t) => ({ ...t, group: OWN_GROUP })) : []; } catch { return []; }
}
function storeOwn(list: Template[]) { try { localStorage.setItem(OWN_KEY, JSON.stringify(list)); return true; } catch { return false; } }
export const allTemplates = (): Template[] => [...TEMPLATES, ...ownTemplates()];
export const findTemplate = (id?: string) => allTemplates().find((t) => t.id === id);
export const isOwn = (id?: string) => !!id && ownTemplates().some((t) => t.id === id);
/** Keep a template of your own (a new one, or replace the one with the same id). */
export function saveOwnTemplate(t: Template): boolean {
  const list = ownTemplates(), i = list.findIndex((x) => x.id === t.id), own = { ...t, group: OWN_GROUP };
  if (i >= 0) list[i] = own; else list.push(own);
  return storeOwn(list);
}
export function deleteOwnTemplate(id: string) { return storeOwn(ownTemplates().filter((t) => t.id !== id)); }
export const newOwnId = () => `own-${Date.now().toString(36)}`;
/** A template as a file you can keep or give to someone. */
export const templateFile = (t: Template) => JSON.stringify({ format: 'molkefkic-textemplate', version: 1, template: { ...t, group: OWN_GROUP } }, null, 1);
export function readTemplateFile(text: string): Template {
  const j = JSON.parse(text), t = j?.format === 'molkefkic-textemplate' ? j.template : null;
  if (!okTemplate(t)) throw new Error('That file is not a MolkeFKIC texture template.');
  return { ...t, id: newOwnId(), group: OWN_GROUP };
}
