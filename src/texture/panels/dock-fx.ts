// TEXTURE panel, dock-fx
// Owns the Effects box: filters on the layer or the selection.
import { FILTERS, Filter, FILTER_CATS } from '../filters';
import { MapId, mapInfo, newLayer, planeOf, nv } from '../set';
import { Ctx } from './context';

export function dockFxPanel(tex: Ctx) {
  Object.assign(tex, { buildFx, applyFx });
  function buildFx() {
    const list = FILTERS.filter((f) => f.cat === tex.ui.filterCat);
    let F: Filter = FILTERS.find((f) => f.id === tex.ui.filterId && f.cat === tex.ui.filterCat) ?? list[0];
    if (F.id !== tex.ui.filterId) { tex.ui.filterId = F.id; tex.ui.filterP = {}; }
    for (const p of F.params) tex.ui.filterP[p.k] ??= p.def;
    tex.fill(tex.fxBox, tex.select('Folder', FILTER_CATS.map((c) => [c, c] as [string, string]), tex.ui.filterCat, (v) => { tex.ui.filterCat = v; tex.saveUi(); tex.buildFx(); }, `${FILTERS.length} effects and generators`),
      tex.select('Effect', list.map((f) => [f.id, f.name] as [string, string]), F.id, (v) => { tex.ui.filterId = v; tex.ui.filterP = {}; tex.saveUi(); tex.buildFx(); }),
      tex.el('div', { class: 'hint' }, F.help),
      ...F.params.map((p) => tex.slider({ label: p.label, min: p.min, max: p.max, step: p.step, get: () => tex.ui.filterP[p.k], put: (v) => { tex.ui.filterP[p.k] = v; tex.saveUi(); }, help: p.help ?? p.label })),
      tex.row(tex.key(F.gen ? 'Make on a new layer' : 'Apply', false, () => tex.applyFx(F), F.gen ? 'Makes the picture on a new layer in the map you are looking at (it tiles)' : 'Apply to the map you are looking at, on this layer', 'red'),
        ...(F.gen ? [tex.key('Make on this layer', false, () => tex.applyFx(F, true))] : [])),
      tex.el('div', { class: 'small' }, 'Works on the map you are looking at (buttons over the picture). Chosen islands limit it.'));
  }

  function applyFx(F: Filter, here = false) {
    const m: MapId = tex.ui.shown === 'nrm' || tex.ui.shown === 'lit' ? 'color' : tex.ui.shown;
    if (F.colourOnly && mapInfo(m).c !== 4) { tex.status(`${F.name} works on colour maps: look at Colour first.`, true); return; }
    let L = tex.layer();
    if (F.gen && !here) { tex.step(`${F.name}`); L = newLayer(tex.s, F.name); tex.s.layers.splice(tex.s.layers.findIndex((x) => x.id === tex.cur) + 1, 0, L); tex.cur = L.id; }
    else { if (L.kind !== 'paint' || L.locked) { tex.status('Pick an unlocked paint layer.', true); return; } tex.step(F.name); }
    const P = planeOf(tex.s, L, m), src = P.toFloat();
    const out = F.run(src, tex.s.w, tex.s.h, P.c, { ...tex.ui.filterP }, { fg: tex.ui.fg, bg: tex.ui.bg, wrap: tex.s.tile !== 'none', seed: tex.ui.filterP.seed ?? 1 });
    if (tex.sel && tex.ui.onlyIslands) for (let i = 0; i < tex.s.w * tex.s.h; i++) if (!tex.sel[i]) for (let k = 0; k < P.c; k++) out[i * P.c + k] = src[i * P.c + k];
    P.fromFloat(out); L.ver = nv(); tex.changed([m]); tex.refreshAll();
  }
}
