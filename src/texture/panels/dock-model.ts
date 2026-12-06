// TEXTURE panel, dock-model
// Owns the Model box: load an FBX and the UV layout.
import { texelDensity, loadModel, islandMap } from '../model';
import { Ctx } from './context';

export function dockModelPanel(tex: Ctx) {
  Object.assign(tex, { buildModel, loadModelFile, loadUvPng });
  function buildModel() {
    tex.fill(tex.modelBox,
      tex.row(tex.key('Load model…', false, () => tex.pickFile('.fbx,.obj,.glb,.gltf', tex.loadModelFile), 'Your FBX from Blender (or OBJ / glTF): its UVs are drawn over the texture, and islands become selectable', 'red'),
        tex.key('Load UV layout PNG…', false, () => tex.pickFile('image/png,image/*', tex.loadUvPng), 'The picture from Blender\'s UV > Export UV Layout, laid over the canvas')),
      ...(tex.model ? [tex.el('div', { class: 'small' }, `${tex.model.name}: ${tex.model.tris.toLocaleString()} triangles, ${tex.model.islands} islands, ${Math.round(tex.model.areaUv * 100)} % of the sheet used. Texel density ${texelDensity(tex.model, tex.s.w, tex.s.h).toFixed(0)} px per unit.`)] : []),
      tex.row(tex.tick('Show UVs', tex.ui.uvWires, (v) => { tex.ui.uvWires = v; tex.saveUi(); tex.draw(); }, 'Show the UV wires / layout picture'), tex.tick('Stay in chosen islands', tex.ui.onlyIslands, (v) => { tex.ui.onlyIslands = v; tex.saveUi(); }, 'Brushes, fills and effects stay inside the islands chosen with the Islands tool')),
      tex.slider({ label: 'UV opacity', min: 0.05, max: 1, step: 0.05, get: () => tex.ui.uvOpacity, put: (v) => { tex.ui.uvOpacity = v; tex.saveUi(); tex.draw(); }, help: 'How strongly the UVs show' }),
      ...(tex.model || tex.uvImg ? [tex.row(tex.key('Clear model', false, () => { tex.model = null; tex.islands = null; tex.uvImg = null; tex.chosen.clear(); tex.makeSel(); tex.buildModel(); tex.draw(); tex.shapeForSet(); tex.lb?.upload(); tex.buildLight(); }))] : []));
  }

  async function loadModelFile(f: File) {
    tex.status(`Reading ${f.name}…`);
    try { tex.model = await loadModel(f); tex.islands = islandMap(tex.model, tex.s.w, tex.s.h); tex.chosen.clear(); tex.makeSel(); tex.buildModel(); tex.draw(); tex.shape3 = 'auto'; tex.shapeForSet(); tex.buildLight(); tex.lb?.upload();
      tex.status(`${f.name}: ${tex.model.islands} UV islands. Click them with the Islands tool (I) to paint only inside them; Fill can fill a whole island.`); }
    catch (e) { tex.status(`Could not read ${f.name}: ${(e as Error).message}`, true); }
  }

  async function loadUvPng(f: File) {
    const url = URL.createObjectURL(f), im = new Image(); im.src = url; await im.decode().catch(() => undefined);
    tex.uvImg = im; tex.buildModel(); tex.draw(); tex.status('UV layout laid over the canvas. Tip: export it from Blender at the same size as this set.');
  }
}
