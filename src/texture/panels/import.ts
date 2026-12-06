// TEXTURE panel, import
// Owns the Import box: PBR map folders (Painter exports, ambientCG, Poly Haven) and brush pictures and brush files.
// The box comes from console-boxes.ts (group Paint).
import { groupFiles, ImportGroup, Found, Img, Role, buildMaps, addImportedLayer, importedSet, tipFromImage, tipToText, tipFromText } from '../import';
import { brushFile, readBrushFile, brushFromTip } from '../library';
import { addUserTip } from '../tips';
import { Brush } from '../brush';
import { saveOut } from '../../desktop/save';
import { Ctx, MY_BRUSHES } from './context';

const TIPS_STORE = 'studiocg.texture.import.tips';   // the pictures of your imported brush tips, so they survive a restart

async function decode(f: File): Promise<Img> {
  const bm = await createImageBitmap(f, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
  const q = c.getContext('2d', { willReadFrequently: true })!; q.drawImage(bm, 0, 0);
  const d = q.getImageData(0, 0, c.width, c.height).data;
  return { w: c.width, h: c.height, rgba: Float32Array.from(d, (v) => v / 255) };
}

export function importPanel(tex: Ctx) {
  let files = new Map<string, File>(), groups: ImportGroup[] = [], pick = 0;
  let tips: Record<string, string> = {};
  try { tips = JSON.parse(localStorage.getItem(TIPS_STORE) || '{}'); } catch { /* */ }
  for (const [name, t] of Object.entries(tips)) { const a = tipFromText(t); if (a) addUserTip(name, a); }
  const saveTips = () => { try { localStorage.setItem(TIPS_STORE, JSON.stringify(tips)); } catch { /* */ } };
  build();

  function build() {
    const g = groups[pick];
    tex.fill(tex.importBox,
      tex.el('div', { class: 'hint' }, 'Bring in a folder of maps exported from Painter, ambientCG, Poly Haven or Blender. Names like Brick_BaseColor, _Normal, _Roughness, _Metallic, _Height, _AO and packed _ORM files are found for you. Plain picture files only: compiled Substance files and Painter presets are not read.'),
      tex.row(tex.key('Pick a folder…', false, () => pickFiles(true), 'Pick a folder of map pictures'), tex.key('Pick files…', false, () => pickFiles(false), 'Pick map pictures one by one')),
      ...(groups.length ? [
        tex.select('Material', groups.map((x, i) => [i, `${x.name} (${Object.keys(x.roles).join(', ')})`] as [number, string]), pick, (v) => { pick = v; build(); }, 'The materials found in what you picked'),
        ...(g.skipped.length ? [tex.el('div', { class: 'small' }, `Not used: ${g.skipped.join(', ')}`)] : []),
        tex.row(tex.key('Add as a layer', false, () => run(false), 'Put the maps on a new top layer of this set, resized to the set. Switches on the maps it needs.', 'red'),
          tex.key('Open as the set', false, () => run(true), 'Replace this set with a tiling set at the pictures\' own size. Undo brings the old one back.')),
      ] : []),
      tex.el('hr'),
      tex.el('div', { class: 'hint' }, 'Brushes: pictures become brush tips (a see-through picture uses its alpha, dark marks on white paper are flipped so the mark paints). A brush file keeps your own brushes, tips included.'),
      tex.row(tex.key('Brush pictures…', false, brushPictures, 'Make a brush from each picture'), tex.key('Open brush file…', false, () => tex.pickFile('.texbrush,.json', openBrushFile), 'Load brushes from a .texbrush file')),
      tex.key('Save my brushes…', false, saveBrushFile, 'Write every brush in My brushes to one .texbrush file'));
  }

  function pickFiles(folder: boolean) {
    const i = tex.el('input', { type: 'file', accept: 'image/*', multiple: true }) as HTMLInputElement;
    if (folder) i.setAttribute('webkitdirectory', '');
    i.onchange = () => {
      files = new Map(); for (const f of Array.from(i.files ?? [])) files.set(f.webkitRelativePath || f.name, f);
      groups = groupFiles([...files.keys()]); pick = 0; build();
      tex.status(groups.length ? `Found ${groups.length} material${groups.length > 1 ? 's' : ''}.` : 'No map names found. Name files like Brick_BaseColor.png, Brick_Normal.png, Brick_Roughness.png.', !groups.length);
    };
    i.click();
  }

  async function run(asSet: boolean) {
    const g = groups[pick]; if (!g) return;
    try {
      const images: Partial<Record<Role, Img>> = {}, flip = g.roles.normal?.flipGreen ?? false;
      await Promise.all((Object.entries(g.roles) as [Role, Found][]).map(async ([role, found]) => { images[role] = await decode(files.get(found.file)!); }));
      tex.step(`Imported ${g.name}`);
      if (asSet) {
        const { set, notes } = importedSet(g.name, images, flip);
        tex.s = set; tex.cur = set.layers[0].id; tex.editMask = false; tex.afterSizeChange(); tex.buildSet(); tex.status(`Opened ${g.name} at ${set.w} x ${set.h}.${notes.length ? ' ' + notes.join('; ') + '.' : ''}`);
      } else {
        const built = buildMaps(images, flip, tex.s.w, tex.s.h), L = addImportedLayer(tex.s, g.name, built);
        tex.cur = L.id; tex.dropComp(); tex.refreshAll(); tex.buildSet();
        tex.status(`Added ${g.name}.${built.notes.length ? ' ' + built.notes.join('; ') + '.' : ''}`);
      }
    } catch (e) { tex.status(`Could not import: ${(e as Error).message}`, true); }
  }

  const keepBrushes = () => { localStorage.setItem(MY_BRUSHES, JSON.stringify(tex.myBrushes)); tex.ui.brushCat = 'My brushes'; };

  function brushPictures() {
    const i = tex.el('input', { type: 'file', accept: 'image/*', multiple: true }) as HTMLInputElement;
    i.onchange = async () => {
      let n = 0; let last: Brush | null = null;
      for (const f of Array.from(i.files ?? [])) {
        const name = f.name.replace(/\.[^.]+$/, ''), a = tipFromImage(await decode(f));
        addUserTip(name, a); tips[name] = tipToText(a); last = brushFromTip(name, name); tex.myBrushes.push(last); n++;
      }
      saveTips(); if (last) { keepBrushes(); tex.chooseBrush(last.id); }
      tex.status(n ? `Made ${n} brush${n > 1 ? 'es' : ''} in My brushes.` : 'No pictures picked.', !n);
    };
    i.click();
  }

  async function openBrushFile(f: File) {
    try {
      const r = readBrushFile(await f.text());
      for (const [name, t] of Object.entries(r.tips)) { const a = tipFromText(t)!; addUserTip(name, a); tips[name] = t; }
      saveTips(); tex.myBrushes.push(...r.brushes); keepBrushes();
      if (r.brushes.length) tex.chooseBrush(r.brushes[0].id);
      tex.status(`Loaded ${r.brushes.length} brush${r.brushes.length === 1 ? '' : 'es'} from ${f.name}.`, !r.brushes.length);
    } catch (e) { tex.status((e as Error).message, true); }
  }

  async function saveBrushFile() {
    if (!tex.myBrushes.length) { tex.status('You have no brushes of your own to save yet.', true); return; }
    const p = await saveOut(new Blob([brushFile(tex.myBrushes, tips)], { type: 'application/json' }), 'my-brushes.texbrush', { name: 'Texture brushes', extensions: ['texbrush'] });
    tex.status(`Saved ${p}.`);
  }
}
