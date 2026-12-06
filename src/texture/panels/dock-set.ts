// TEXTURE panel, dock-set
// Owns the Set box: templates, your own templates, new, open, save, import a map.
import { ownTemplates, TEMPLATE_GROUPS, TEMPLATES, OWN_GROUP, findTemplate, SIZES, Template, isOwn, newOwnId, saveOwnTemplate, deleteOwnTemplate, templateFile, readTemplateFile, fromTemplate } from '../templates';
import { MAPS, MapId, resizeSet, setBits, TextureSet, mapInfo, newLayer, planeOf, SetGroup, newGroup, addSet, blankSlot, copySlot, removeSet, groupNames, slotName } from '../set';
import { Bits } from '../plane';
import { saveOut } from '../../desktop/save';
import { safeName } from '../export';
import { knownPreset } from '../export-presets';
import { evenStrips } from '../trim';
import { islandMap } from '../model';
import { groupJson, readGroupJson } from '../project';
import { askText } from '../../ui/dialog';
import { lum } from '../composite';
import { Ctx, Snap } from './context';

export function dockSetPanel(tex: Ctx) {
  /** This model's material slots. The open slot is always tex.s; it is written back into the group before the group is read or switched. */
  let group: SetGroup = newGroup(tex.s);
  const syncGroup = () => { group.sets[group.active] = tex.s; return group; };
  /** Undo belongs to one slot, so each slot keeps its own History while another is open. */
  let hists: ({ u: Snap[]; r: Snap[] } | undefined)[] = [];
  const showSlot = () => { tex.s = group.sets[group.active]; tex.cur = tex.s.layers[tex.s.layers.length - 1].id; tex.editMask = false; tex.afterSizeChange(); tex.buildSet(); };
  const openSlot = (i: number) => { syncGroup(); hists[group.active] = tex.hist.stash(); group.active = i; tex.hist.unstash(hists[i]); hists[i] = undefined; showSlot(); };
  /** Put a new slot after the open one and open it. */
  const insertSlot = (make: (from: TextureSet) => TextureSet) => {
    syncGroup(); hists[group.active] = tex.hist.stash(); hists.splice(group.active + 1, 0, undefined);
    addSet(group, make(tex.s)); showSlot();
  };
  const dropSlot = () => {
    syncGroup(); const i = group.active;
    if (!removeSet(group, i)) { tex.status('A model keeps at least one slot.', true); return; }
    hists.splice(i, 1); tex.hist.clear(); tex.hist.unstash(hists[group.active]); hists[group.active] = undefined; showSlot();
  };
  Object.assign(tex, { slots, groupText, restoreGroup, buildSet, templateOfSet, ownBox, newFromTemplate, afterSizeChange, saveSet, openSet, importMap });
  function buildSet() {
    const mine = ownTemplates();
    const groups = [...TEMPLATE_GROUPS.flatMap((gname) => TEMPLATES.filter((t) => t.group === gname).map((t) => [t.id, `${gname}: ${t.name}`] as [string, string])),
      ...mine.map((t) => [t.id, `${OWN_GROUP}: ${t.name}`] as [string, string])];
    const tpl = findTemplate(tex.ui.templateId) ?? TEMPLATES[0];
    const sizes: [number, string][] = [...SIZES.map((n) => [n, String(n)] as [number, string]), [0, 'Your own…']];
    const wSel = tex.select('Width', sizes, SIZES.includes(tex.ui.customW) ? tex.ui.customW : 0, (v) => { tex.ui.customW = v || tex.ui.customW; tex.saveUi(); tex.buildSet(); }, 'Width in pixels. Powers of two (256, 512, 1024...) suit game engines best.');
    const hSel = tex.select('Height', sizes, SIZES.includes(tex.ui.customH) ? tex.ui.customH : 0, (v) => { tex.ui.customH = v || tex.ui.customH; tex.saveUi(); tex.buildSet(); }, 'Height in pixels.');
    const own = tex.el('div', { class: 'row' },
      tex.el('label', { class: 'f' }, 'W', Object.assign(tex.el('input', { type: 'number', min: 8, max: 8192, value: tex.ui.customW }) as HTMLInputElement, { onchange: (e: Event) => { tex.ui.customW = Math.max(8, Math.min(8192, +(e.target as HTMLInputElement).value)); tex.saveUi(); } })),
      tex.el('label', { class: 'f' }, 'H', Object.assign(tex.el('input', { type: 'number', min: 8, max: 8192, value: tex.ui.customH }) as HTMLInputElement, { onchange: (e: Event) => { tex.ui.customH = Math.max(8, Math.min(8192, +(e.target as HTMLInputElement).value)); tex.saveUi(); } })));
    const maps = tex.el('div', { class: 'row wrap' }, ...MAPS.map((m) => tex.tick(m.short, tex.s.maps.includes(m.id), (v) => {
      tex.step(v ? `Switched on ${m.name}` : `Switched off ${m.name}`);
      tex.s.maps = MAPS.map((x) => x.id).filter((id) => id === m.id ? v : tex.s.maps.includes(id)); if (!tex.s.maps.length) tex.s.maps = ['color'];
      if (!tex.s.maps.includes(tex.ui.shown as MapId) && tex.ui.shown !== 'nrm' && tex.ui.shown !== 'lit') tex.ui.shown = tex.s.maps[0];
      tex.dropComp(); tex.refreshAll();
    }, m.help)));
    tex.fill(tex.setBox,
      slotsBox(),
      tex.el('div', { class: 'small' }, `${tex.s.name} · ${tex.s.w} x ${tex.s.h} · ${tex.s.bits}-bit · ${tex.s.layers.length} layer${tex.s.layers.length > 1 ? 's' : ''}`),
      tex.select('Template', groups, tpl.id, (v) => { tex.ui.templateId = v; const t = findTemplate(v)!; tex.ui.customW = t.w; tex.ui.customH = t.h; tex.saveUi(); tex.buildSet(); }, 'A starting point: size, maps, tiling, guides and export settings. Everything stays editable.'),
      tex.el('div', { class: 'hint' }, tpl.help),
      tex.ownBox(tpl),
      tex.row(wSel, hSel), own,
      tex.row(tex.key('New set', false, () => tex.newFromTemplate(tpl), 'Start a new texture set from this template at the size above (the current one stays in History)', 'red'),
        tex.key('Resize this set', false, () => { if (tex.ui.customW === tex.s.w && tex.ui.customH === tex.s.h) return; tex.step(`Resized to ${tex.ui.customW} x ${tex.ui.customH}`); resizeSet(tex.s, tex.ui.customW, tex.ui.customH); tex.afterSizeChange(); }, 'Resample every layer to the size above')),
      tex.el('div', { class: 'small' }, 'Maps in this set:'), maps,
      tex.select('Bit depth', [[8, '8-bit (hand-painted)'], [16, '16-bit (smooth height, PBR)']], tex.s.bits, (v) => { tex.step(`${v}-bit`); setBits(tex.s, v as Bits); tex.dropComp(); tex.refreshAll(); }, '16-bit stops banding in height and normal maps. 8-bit is plenty for painted colour.'),
      tex.select('Tiling', [['none', 'Does not tile'], ['both', 'Tiles both ways (walls, ground)'], ['x', 'Tiles sideways (trims)'], ['y', 'Tiles up and down']], tex.s.tile, (v) => { tex.step('Tiling'); tex.s.tile = v as TextureSet['tile']; if (v !== 'none') tex.ui.tiled = true; tex.dropComp(); tex.refreshAll(); }, 'Tiling sets paint round the edges, so there is never a seam.'),
      tex.el('label', { class: 'f', title: 'The name used for the exported files' }, 'Name', Object.assign(tex.el('input', { type: 'text', value: tex.s.name }) as HTMLInputElement, { onchange: (e: Event) => { tex.s.name = (e.target as HTMLInputElement).value || 'Texture'; tex.persist(); tex.buildExport(); } })),
      tex.row(tex.key('Save set', false, tex.saveSet, 'Save everything (layers, masks, settings) as a .texset file you can open again'), tex.key('Open set', false, () => tex.pickFile('.texset,.json', tex.openSet), 'Open a .texset file')),
      tex.row(tex.key('Import picture', false, () => tex.pickFile('image/*', (f) => tex.pictureFromBlob(f, f.name.replace(/\.[^.]+$/, ''))), 'Bring in a picture (PNG, JPG, TGA-as-PNG...) to place, size and turn, then it becomes a layer'),
        tex.key('Import into map…', false, tex.importMap, 'Load an existing texture (from your engine or another app) straight into one map of a new layer, at the set\'s size')),
    );
  }

  // ---------- material slots (several texture sets on one model) ----------
  function slotsBox() {
    syncGroup();
    const names = groupNames(group), nameIn = tex.el('input', { type: 'text', value: tex.s.slot ?? '', placeholder: slotName({ ...tex.s, slot: undefined }), title: 'The Unity material this slot is exported for. Letters, digits and underscores.' }) as HTMLInputElement;
    nameIn.onchange = () => { tex.s.slot = nameIn.value.trim() || undefined; tex.persist(); tex.buildSet(); tex.buildExport(); };
    return tex.el('div', {},
      tex.select('Material slot', group.sets.map((x, i) => [i, `${i + 1}. ${x.name} (${names[i]})`] as [number, string]), group.active, openSlot, 'Each slot is its own texture set with its own layers. It exports into a group named for its Unity material.'),
      tex.el('label', { class: 'f' }, 'Unity material', nameIn),
      tex.row(
        tex.key('New slot', false, () => insertSlot((from) => blankSlot(from, `${from.name} ${group.sets.length + 1}`)), 'Add an empty slot after this one, with this set\'s size, maps and tiling'),
        tex.key('Copy slot', false, () => insertSlot((from) => copySlot(from, `${from.name} copy`)), 'Add a copy of this slot with all its layers'),
        tex.key('Remove slot', false, dropSlot, 'Take this slot out of the model for good. The last slot cannot go')),
    );
  }

  // ---------- your own templates ----------
  /** This set and the current export settings as a template. */
  function templateOfSet(id: string, name: string): Template {
    const from = findTemplate(tex.s.template);
    return { id, name, group: OWN_GROUP, help: `Your template: ${tex.s.w} x ${tex.s.h}, ${tex.s.bits}-bit, ${tex.s.maps.map((m) => mapInfo(m).name).join(', ')}.`,
      w: tex.s.w, h: tex.s.h, bits: tex.s.bits, maps: tex.s.maps.slice(), tile: tex.s.tile, guide: from?.guide,
      shape: tex.model || tex.shape3 === 'auto' ? (from?.shape ?? 'model') : tex.shape3 as Template['shape'],
      preset: tex.ui.exp.preset, edge: tex.ui.exp.edge, filter: tex.ui.exp.filter, era: tex.s.era };
  }

  tex.deleteArmed = '';

  function ownBox(tpl: Template) {
    const nameIn = tex.el('input', { type: 'text', value: isOwn(tpl.id) ? tpl.name : tex.s.name, title: 'The template\'s name in the list' }) as HTMLInputElement;
    const saveNew = () => {
      const t = tex.templateOfSet(newOwnId(), nameIn.value.trim() || tex.s.name);
      if (!saveOwnTemplate(t)) { tex.status('Could not keep the template in app storage.', true); return; }
      tex.ui.templateId = t.id; tex.s.template = t.id; tex.saveUi(); tex.buildSet(); tex.status(`Saved "${t.name}" under ${OWN_GROUP}.`);
    };
    const keys = [tex.key('Save as template', false, saveNew, 'Keep this set\'s size, maps, bit depth, tiling, era and the Export settings as a template of your own (the paint is not kept: use Save set for that)')];
    if (isOwn(tpl.id)) keys.push(
      tex.key('Update', false, () => { const t = tex.templateOfSet(tpl.id, nameIn.value.trim() || tpl.name); saveOwnTemplate(t); tex.buildSet(); tex.status(`Updated "${t.name}" from this set.`); }, 'Replace this template with this set\'s settings and the name above'),
      tex.key('Rename', false, () => { const n = nameIn.value.trim(); if (!n) return; saveOwnTemplate({ ...tpl, name: n }); tex.buildSet(); tex.status(`Renamed to "${n}".`); }, 'Give this template the name above'),
      tex.key(tex.deleteArmed === tpl.id ? 'Sure? Delete' : 'Delete', tex.deleteArmed === tpl.id, () => {
        if (tex.deleteArmed !== tpl.id) { tex.deleteArmed = tpl.id; tex.buildSet(); return; }
        tex.deleteArmed = ''; deleteOwnTemplate(tpl.id); tex.ui.templateId = TEMPLATES[0].id; tex.saveUi(); tex.buildSet(); tex.status(`Deleted the template "${tpl.name}".`);
      }, 'Remove this template from the list (click twice). Sets made from it are not touched'),
      tex.key('Export…', false, async () => { const p = await saveOut(new Blob([templateFile(tpl)], { type: 'application/json' }), `${safeName(tpl.name)}.textemplate`, { name: 'Texture template', extensions: ['textemplate'] }); tex.status(`Saved ${p}.`); }, 'Save this template as a file, to keep or to give to someone'));
    keys.push(tex.key('Import…', false, () => tex.pickFile('.textemplate,.json', async (f) => {
      try { const t = readTemplateFile(await f.text()); saveOwnTemplate(t); tex.ui.templateId = t.id; tex.ui.customW = t.w; tex.ui.customH = t.h; tex.saveUi(); tex.buildSet(); tex.status(`Added "${t.name}" under ${OWN_GROUP}.`); }
      catch (e) { tex.status((e as Error).message, true); }
    }), 'Add a template from a .textemplate file'));
    return tex.el('div', {}, tex.el('label', { class: 'f' }, 'Template name', nameIn), tex.el('div', { class: 'row wrap' }, ...keys));
  }

  function newFromTemplate(t: Template) {
    tex.step(`New set: ${t.name}`);
    tex.s = fromTemplate(t, { w: tex.ui.customW, h: tex.ui.customH }); group = newGroup(tex.s); hists = []; tex.cur = tex.s.layers[0].id; tex.editMask = false; if (t.guide === 'trim') tex.s.trims = evenStrips(tex.s.h, 8); tex.ui.templateId = t.id;
    tex.ui.exp = { ...tex.ui.exp, preset: knownPreset(t.preset), edge: t.edge, filter: t.filter }; tex.ui.shown = 'color'; tex.ui.tiled = t.tile !== 'none';
    tex.afterSizeChange(); tex.saveUi();
  }

  function slots() { syncGroup(); return { sets: group.sets, names: groupNames(group) }; }
  function groupText() { return groupJson(syncGroup()); }
  function restoreGroup(text: string) {
    group = readGroupJson(text); hists = []; tex.hist.clear();
    tex.s = group.sets[group.active]; tex.cur = tex.s.layers[tex.s.layers.length - 1].id; tex.editMask = false;
    tex.afterSizeChange();
  }

  function afterSizeChange() { if (tex.shape3 === 'auto') tex.shapeForSet(); tex.islands = tex.model ? islandMap(tex.model, tex.s.w, tex.s.h) : null; tex.chosen.clear(); tex.makeSel(); tex.dropComp(); tex.view.zoom = 1; tex.view.panX = tex.view.panY = 0; tex.refreshAll(); }

  async function saveSet() { const n = safeName(tex.s.name); const p = await saveOut(new Blob([groupJson(syncGroup())], { type: 'application/json' }), `${n}.texset`, { name: 'Texture set', extensions: ['texset'] }); tex.status(`Saved ${p}.`); }

  async function openSet(f: File) {
    try { restoreGroup(await f.text()); tex.status(`Opened ${f.name}.`); }
    catch (e) { tex.status((e as Error).message, true); }
  }

  function importMap() {
    tex.pickFile('image/*', async (f) => {
      const ask = tex.s.maps.map((m) => `${mapInfo(m).name}`).join(', ');
      const answer = await askText('Load an existing texture', `Which map is ${f.name}? (${ask})`, tex.guessMap(f.name));
      if (!answer?.trim()) return; // Cancel (or an empty answer) imports nothing
      const want = answer.trim().toLowerCase();
      const m = tex.s.maps.find((x) => mapInfo(x).name.toLowerCase().startsWith(want.slice(0, 3)) || x === want);
      if (!m) { tex.status('No such map switched on in this set.', true); return; }
      const bm = await createImageBitmap(f), c = document.createElement('canvas'); c.width = tex.s.w; c.height = tex.s.h;
      const q = c.getContext('2d')!; q.imageSmoothingQuality = 'high'; q.drawImage(bm, 0, 0, tex.s.w, tex.s.h);
      const d = q.getImageData(0, 0, tex.s.w, tex.s.h).data, info = mapInfo(m), f2 = new Float32Array(tex.s.w * tex.s.h * info.c);
      for (let i = 0; i < tex.s.w * tex.s.h; i++) { if (info.c === 2) { f2[i * 2] = lum(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) / 255; f2[i * 2 + 1] = d[i * 4 + 3] / 255; } else for (let k = 0; k < 4; k++) f2[i * 4 + k] = d[i * 4 + k] / 255; }
      tex.step(`Imported ${f.name} as ${info.name}`);
      const L = newLayer(tex.s, `${info.name}: ${f.name.replace(/\.[^.]+$/, '')}`); planeOf(tex.s, L, m).fromFloat(f2);
      const i = tex.s.layers.findIndex((x) => x.id === tex.cur); tex.s.layers.splice(i + 1, 0, L); tex.cur = L.id;
      tex.changed([m]); tex.refreshAll();
    });
  }

  tex.guessMap = (n: string) => { n = n.toLowerCase(); return /norm|nrm/.test(n) ? 'normal' : /rough/.test(n) ? 'roughness' : /metal/.test(n) ? 'metal' : /ao|occl/.test(n) ? 'ambient' : /height|disp|bump/.test(n) ? 'height' : /emi|glow/.test(n) ? 'emission' : 'colour'; };
}
