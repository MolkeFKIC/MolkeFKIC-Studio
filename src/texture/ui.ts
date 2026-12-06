// TEXTURE tab: make texture sheets, trim sheets and atlases for your models (MolkeFKIC, 3 Dec 2026). Not bound by the
// 1985-95 rule: modern conveniences everywhere, period limits only when you switch an era palette on.
// One texture set = every map of one material (Colour, Height, Roughness, Metal, AO, Emission, Normal), painted in
// layers. Load your FBX (or the UV layout from Blender) and paint over the UVs; paste pictures straight in and
// place them with the shared transform handles; tiling sets paint round the edges; export packs the maps for
// the game's master material, URP, HDRP or Blender, with the edges bled (dilated) or the see-through kept.
import { loadWork } from './project';
import { findTemplate } from './templates';
import { exportFiles } from './export';
import { Ctx, Tool } from './panels/context';
import { PANELS } from './panels';

export function startTexture(root: HTMLElement) {
  const tex = { root } as Ctx;
  for (const start of PANELS) start(tex);
  tex.shapeForSet();
  tex.refreshAll();

  // bring back the work from last time
  void loadWork('current').then((j) => { if (!j) return; try { tex.restoreGroup(j); tex.status(`Welcome back: ${tex.s.name} (${tex.s.w} x ${tex.s.h}).`); } catch { /* start fresh */ } });

  return {
    refresh: () => { tex.draw(); },
    /** for tests: the live set and a few actions */
    test: { get set() { return tex.s; }, newFromTemplate: (id: string, w?: number, h?: number) => { const t = findTemplate(id)!; tex.ui.customW = w ?? t.w; tex.ui.customH = h ?? t.h; tex.newFromTemplate(t); },
      choose: tex.chooseBrush, exportFiles: () => exportFiles(tex.s, tex.exportOpts()), status: () => tex.statusEl.textContent, picture: (c: HTMLCanvasElement) => tex.startFloating(c, 'Test picture'), commit: () => tex.commitFloating(), get lb() { return tex.lb; }, kitRun: (name: string) => { const b = Array.from(tex.kitBox.querySelectorAll('button')).find((x) => x.textContent === name); b?.click(); }, mat: (rgba: Float32Array) => { tex.setPhoto(rgba, 'Test photo'); tex.makeMat(); }, setTool: (x: Tool) => { tex.ui.tool = x; tex.buildTools(); }, model: (f: File) => tex.loadModelFile(f) },
  };
}
