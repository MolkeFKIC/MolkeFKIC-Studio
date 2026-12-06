// TEXTURE panel, bake
// Owns the Bake box: ambient occlusion, curvature, thickness, position and world normal from the loaded model, and a
// normal map from a second, high-detail model (src/texture/bake.ts). Each bake becomes a layer (maps.ts decides which).
import { bake, BAKE_KINDS, BakeKind } from '../bake';
import { bakedLayer, bakePlan } from '../maps';
import { loadModel, ModelInfo } from '../model';
import { MAPS } from '../set';
import { Ctx } from './context';

export function bakePanel(tex: Ctx): HTMLFieldSetElement {
  const box = tex.bakeBox;
  const st = { kinds: new Set<BakeKind>(['ao', 'curvature']), rays: 64, thick: 0.5, search: 0.08, high: null as ModelInfo | null, ctl: null as { cancelled: boolean } | null };
  const bar = tex.el('progress', { max: 1, value: 0, style: 'width:100%;display:none' }) as HTMLProgressElement;
  tex.buildBake = buildBake;

  function buildBake() {
    const running = !!st.ctl;
    tex.fill(box,
      tex.el('div', { class: 'hint' }, 'Bake shading from your model onto new layers. Uses the model in Model and UVs; the sheet size is the bake size. Tiled, so 4096 is fine.'),
      tex.el('div', { class: 'row wrap' }, ...BAKE_KINDS.map((k) => tex.tick(k.name, st.kinds.has(k.id), (v) => { v ? st.kinds.add(k.id) : st.kinds.delete(k.id); }, k.help))),
      tex.slider({ label: 'Rays (AO, thickness)', min: 16, max: 256, step: 16, get: () => st.rays, put: (v) => { st.rays = v; }, help: 'Directions to look from. More is smoother and slower.' }),
      tex.slider({ label: 'Thickness reach', min: 0.05, max: 1, step: 0.05, get: () => st.thick, put: (v) => { st.thick = v; }, help: 'How far a ray may travel inside the model, as a share of its size, before it counts as fully thick.' }),
      tex.row(tex.key(st.high ? `High model: ${st.high.name}` : 'Load high model…', false, () => tex.pickFile('.fbx,.obj,.glb,.gltf', loadHigh), 'A detailed copy of the model, in the same place, for the normal map'),
        ...(st.high ? [tex.key('Clear', false, () => { st.high = null; buildBake(); })] : [])),
      tex.slider({ label: 'Search distance', min: 0.01, max: 0.5, step: 0.01, get: () => st.search, put: (v) => { st.search = v; }, help: 'How far the high model may sit from the low one, as a share of the model\'s size.' }),
      tex.row(running ? tex.key('Cancel bake', false, () => { if (st.ctl) st.ctl.cancelled = true; }, 'Stop; the set stays as it was', 'red') : tex.key('Bake', false, run, 'Bake the ticked maps onto new layers', 'red')),
      bar);
  }

  async function loadHigh(f: File) {
    tex.status(`Reading ${f.name}…`);
    try { st.high = await loadModel(f); st.kinds.add('normalMap'); buildBake(); tex.status(`${f.name}: ${st.high.tris.toLocaleString()} triangles. It must sit exactly where the low model sits.`); }
    catch (e) { tex.status(`Could not read ${f.name}: ${(e as Error).message}`, true); }
  }

  async function run() {
    const kinds = BAKE_KINDS.map((k) => k.id).filter((k) => st.kinds.has(k));
    if (!tex.model) { tex.status('Baking needs your model: load it in Model and UVs first.', true); return; }
    if (!kinds.length) { tex.status('Tick at least one map to bake.', true); return; }
    if (kinds.includes('normalMap') && !st.high) { tex.status('The normal map needs a high-detail model: press Load high model.', true); return; }
    const set = tex.s, ctl = { cancelled: false }; st.ctl = ctl; buildBake(); bar.style.display = '';
    try {
      const res = await bake(tex.model, kinds, {
        w: set.w, h: set.h, bits: set.bits, rays: st.rays, thickDist: st.thick, search: st.search, high: st.high, signal: ctl,
        onProgress: (d, t, label) => { bar.max = t; bar.value = d; tex.status(`Baking ${label}… ${Math.round(d / t * 100)} %`); },
      });
      if (!res) { tex.status('Bake cancelled. Nothing changed.'); return; }
      if (tex.s !== set || set.w !== res.w || set.h !== res.h || set.bits !== res.bits) { tex.status('The slot or its size changed while it baked, so the result was dropped. Bake again.', true); return; }
      tex.step(`Baked ${res.maps.length} map${res.maps.length > 1 ? 's' : ''} from the model`);
      for (const m of res.maps) {
        const plan = bakePlan(m.kind, set);
        if (!set.maps.includes(plan.map)) set.maps = MAPS.map((x) => x.id).filter((id) => set.maps.includes(id) || id === plan.map);
        const L = bakedLayer(set, m.kind, m.plane);
        set.layers.splice(set.layers.findIndex((x) => x.id === tex.cur) + 1, 0, L); tex.cur = L.id;
      }
      tex.dropComp(); tex.refreshAll();
      tex.status(`Baked ${res.maps.length} map${res.maps.length > 1 ? 's' : ''} in ${(res.ms / 1000).toFixed(1)} s (${res.tiles} tile${res.tiles > 1 ? 's' : ''}). Each is a new layer: hidden ones are switched on in the Layers box.`);
    } catch (e) { tex.status(`Bake failed: ${(e as Error).message}`, true); }
    finally { st.ctl = null; bar.style.display = 'none'; bar.value = 0; buildBake(); }
  }
  buildBake();
  return box;
}
