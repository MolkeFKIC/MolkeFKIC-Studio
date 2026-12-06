// TEXTURE panel, export
// Owns the Export box: presets, edge mode and writing the files.
import { PRESETS, PresetId, ExportOpts, exportFiles, safeName } from '../export';
import { KINDS, FORMATS, LOOKS, Kind, Format, lookOf, sizesFor, planExport, exportAny } from '../export-presets';
import { saveOut } from '../../desktop/save';
import { zip } from '../../paint/zip';
import { Ctx } from './context';

export function exportPanel(tex: Ctx) {
  Object.assign(tex, { buildExport, exportOpts, doExport, exportColour });
  function buildExport() {
    const E = tex.ui.exp, set = <K extends keyof typeof E>(k: K, v: (typeof E)[K]) => { E[k] = v; if ((k === 'kind' || k === 'look') && E.size && !sizesFor(E.kind ?? 'unity', E.look).includes(E.size)) E.size = 0; tex.saveUi(); tex.buildExport(); };
    const kind: Kind = E.kind ?? 'unity', K = KINDS.find((k) => k.id === kind)!, P = PRESETS.find((p) => p.id === E.preset)!;
    const L = kind === 'unity' ? null : lookOf(E.look, kind), plan = planExport(tex.s, tex.exportOpts()), sizes = sizesFor(kind, L?.id);
    tex.fill(tex.exportBox,
      tex.select('Type', KINDS.map((k) => [k.id, k.name] as [Kind, string]), kind, (v) => set('kind', v), 'PBR and Non-PBR are the new export types. Export for Unity is the original export, unchanged.'),
      tex.el('div', { class: 'hint' }, K.help),
      ...(L ? [
        tex.select('Look', LOOKS.filter((l) => l.kind === kind).map((l) => [l.id, l.name] as [string, string]), L.id, (v) => set('look', v), 'Which maps are written and how they are packed'),
        tex.el('div', { class: 'hint' }, L.help),
        tex.select('File type', FORMATS.map((f) => [f.id, f.name] as [Format, string]), E.format ?? 'png', (v) => set('format', v), FORMATS.find((f) => f.id === (E.format ?? 'png'))!.help),
        tex.select('Size', [[0, `Set size (${tex.s.w} x ${tex.s.h})`] as [number, string], ...sizes.map((n) => [n, n === 8192 ? '8192 (very large)' : `${n}`] as [number, string])], sizes.includes(E.size ?? 0) ? (E.size ?? 0) : 0, (v) => set('size', v), 'Written size of the longer side. The set itself is not changed. 64 is offered for Diffuse only (pixel art).'),
        tex.select('Height bits', [[8, '8-bit'], [16, '16-bit']], E.heightBits ?? 16, (v) => set('heightBits', v)),
        tex.select('Normal bits', [[8, '8-bit'], [16, '16-bit']], E.normalBits ?? 8, (v) => set('normalBits', v)),
        ...plan.warnings.map((w) => tex.el('div', { class: 'small' }, w)),
      ] : [
        tex.select('For', PRESETS.map((p) => [p.id, p.name] as [PresetId, string]), E.preset, (v) => set('preset', v), 'Which maps are written and how they are packed'),
        tex.el('div', { class: 'hint' }, P.help),
      ]),
      tex.select('Edges', [['dilate', 'Bleed the colour out (no seams)'], ['alpha', 'Keep see-through (decals, cut-outs)'], ['none', 'As painted']], E.edge, (v) => set('edge', v), 'Bleeding (dilation) spreads the edge colours into the empty space so mipmaps never show dark seams'),
      ...(E.edge === 'dilate' ? [tex.slider({ label: 'Bleed (px, 0 = all)', min: 0, max: 64, step: 1, get: () => E.pad, put: (v) => { E.pad = v; tex.saveUi(); }, help: '0 fills all the empty space; 8-16 is the usual padding' })] : []),
      tex.select(L ? 'Other maps bits' : 'Bits', [['auto', L ? 'Auto (the set\'s own)' : 'Auto (16 for height)'], [8, '8-bit'], [16, '16-bit']], E.bits, (v) => set('bits', v)),
      ...(L ? [] : [tex.select('Filter in Unity', [['bilinear', 'Bilinear'], ['trilinear', 'Trilinear'], ['point', 'Point (pixel art, retro)']], E.filter, (v) => set('filter', v))]),
      ...(L && L.directX === undefined ? [tex.tick('DirectX normal', E.directX, (v) => set('directX', v), 'Green down: only for DirectX tools. Blender and glTF want it off.')] : []),
      ...(L ? [] : [tex.row(tex.tick('Mipmaps', E.mipmaps, (v) => set('mipmaps', v)), tex.tick('Compress', E.compress, (v) => set('compress', v)), tex.tick('DirectX normal', E.directX, (v) => set('directX', v), 'Green down: only for Unreal or DirectX tools. Unity and Blender want it off.'))]),
      ...(L ? [] : [tex.tick('Also layered Photoshop files (.psd)', !!E.psd, (v) => set('psd', v), 'One .psd per map with every layer kept (names, opacity, blend modes, clipping), in a Photoshop~ folder Unity skips. Adjustment layers arrive baked as pixels.'),
      tex.tick('Add Unity importer + Blender add-on', E.scripts, (v) => set('scripts', v), 'texset.json tells Unity the right import settings; Assets > MolkeFKIC > Make Material builds the material. The Blender add-on loads the set onto a material.')]),
      tex.row(tex.key('Export…', false, tex.doExport, 'Write the zip: MolkeFKIC_Textures/<name>/ ready to drop into Assets', 'red'), tex.key('Export colour PNG', false, tex.exportColour, 'Just the colour map as one PNG (with your edge setting)')),
      tex.el('div', { class: 'small' }, tex.model ? 'Bleeding uses your model\'s UV islands to know which pixels belong to it.' : 'No model loaded: bleeding uses the painted (non see-through) pixels.'));
  }

  function exportOpts(): ExportOpts { return { ...tex.ui.exp, name: tex.s.name, keep: tex.islands ? Uint8Array.from(tex.islands, (v) => v >= 0 ? 1 : 0) : null }; }

  async function doExport() {
    tex.status('Exporting…');
    await new Promise((r) => setTimeout(r, 20));
    try { const files = await exportSlots(); const p = await saveOut(zip(files), `${safeName(tex.s.name)}_textures.zip`, { name: 'Zip', extensions: ['zip'] });
      tex.status(`Exported ${files.filter((f) => /\.(png|tga|exr)$/.test(f.name)).length} maps to ${p}. ${(tex.ui.exp.kind ?? 'unity') === 'unity' ? 'Unzip into your Unity Assets folder.' : 'Unzip it where your tool reads textures.'}`); }
    catch (e) { tex.status(`Export failed: ${(e as Error).message}`, true); }
  }

  /** One slot exports as before. Several slots each write their own folder, named by `groupNames`, into one zip. */
  async function exportSlots() {
    const { sets, names } = tex.slots();
    if (sets.length === 1) return exportAny(tex.s, tex.exportOpts());
    const files: { name: string; data: Uint8Array }[] = [], seen = new Set<string>(), o = tex.exportOpts();
    for (const [i, s] of sets.entries()) {
      const keep = o.keep && o.keep.length === s.w * s.h ? o.keep : null;
      for (const f of await exportAny(s, { ...o, name: names[i], keep })) if (!seen.has(f.name)) { seen.add(f.name); files.push(f); } // the Unity and Blender scripts repeat in every slot
    }
    return files;
  }

  async function exportColour() {
    const files = exportFiles(tex.s, { ...tex.exportOpts(), preset: 'painted', scripts: false }), f = files.find((x) => /BaseColor/.test(x.name))!;
    const p = await saveOut(new Blob([f.data], { type: 'image/png' }), `${safeName(tex.s.name)}_BaseColor.png`, { name: 'PNG', extensions: ['png'] }); tex.status(`Saved ${p}.`);
  }
}
