// TEXTURE panel, dock-kit
// Owns the Kit box: hand-painted bakes from the model.
import { Blend, MapId, MAPS, newLayer, planeOf, mapInfo, nv } from '../set';
import { LightBox } from '../lightbox';
import { curvature, gradient as bakeGradient, paintedLight, edgeWear } from '../kit';
import { Plane } from '../plane';
import { Ctx } from './context';

export function dockKitPanel(tex: Ctx) {
  Object.assign(tex, { bakeLayer, needModel, curvNow, buildKit });
  tex.kit = { into: 'color' as 'color' | 'ao', curvStrength: 2, low: 0.25, high: 0.75, wrap: 0.4, steps: 0, wear: 0.4, breakup: 0.6, seed: 3, wearColour: [0.85, 0.8, 0.7] };

  tex.curvCache = null;

  tex.greyRgba = (v: Float32Array) => { const n = tex.s.w * tex.s.h, o = new Float32Array(n * 4); for (let i = 0; i < n; i++) { o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = v[i * 2]; o[i * 4 + 3] = v[i * 2 + 1]; } return o; };

  function bakeLayer(name: string, v: Float32Array, blend: Blend, opacity: number, into: MapId = 'color') {
    tex.step(`Baked ${name}`);
    if (!tex.s.maps.includes(into)) tex.s.maps = MAPS.map((m) => m.id).filter((id) => tex.s.maps.includes(id) || id === into);
    const L = newLayer(tex.s, name); L.blend = blend; L.opacity = opacity;
    planeOf(tex.s, L, into).fromFloat(mapInfo(into).c === 4 ? tex.greyRgba(v) : v);
    tex.s.layers.splice(tex.s.layers.findIndex((x) => x.id === tex.cur) + 1, 0, L); tex.cur = L.id; L.ver = nv(); tex.dropComp(); tex.refreshAll();
  }

  function needModel(): LightBox | null {
    if (!tex.lb || !tex.lb.bakeable) { tex.status('Bakes need your model (or the cube, ball or cylinder) in the light box, with UVs inside the sheet.', true); return null; }
    if (tex.s.w > 4096 || tex.s.h > 4096) { tex.status('Bakes work up to 4096 x 4096.', true); return null; }
    return tex.lb;
  }

  function curvNow(L: LightBox) {
    const key = `${tex.model?.name ?? tex.shape3}|${tex.s.w}|${tex.s.h}|${tex.kit.curvStrength}`;
    if (tex.curvCache?.key !== key) tex.curvCache = { key, f: curvature(L.bakeNormals(tex.s.w, tex.s.h), L.bakePositions(tex.s.w, tex.s.h), tex.s.w, tex.s.h, tex.kit.curvStrength * Math.sqrt(tex.s.w * tex.s.h) / 512) };
    return tex.curvCache.f;
  }

  function buildKit() {
    const n = (label: string, k: 'curvStrength' | 'low' | 'high' | 'wrap' | 'steps' | 'wear' | 'breakup' | 'seed', min: number, max: number, st: number, help: string) => tex.slider({ label, min, max, step: st, get: () => tex.kit[k], put: (v) => { tex.kit[k] = v; }, help });
    const run = (what: string, f: () => void) => () => { const L = tex.needModel(); if (!L) return; tex.status(`Baking ${what}…`); setTimeout(() => { try { f(); tex.status(`${what} baked onto a new layer: paint over it, lower its opacity, mask it or delete it.`); } catch (e) { tex.status(`Bake failed: ${(e as Error).message}`, true); } }, 30); };
    tex.fill(tex.kitBox,
      tex.el('div', { class: 'hint' }, 'Start a hand-painted texture the way the classics were painted: bake shading from your model onto layers, then paint over it. Uses the model in the light box.'),
      ...(tex.s.maps.includes('ao') ? [tex.select('AO goes into', [['color', 'The colour (hand-painted)'], ['ao', 'The AO map (PBR)']], tex.kit.into, (v) => { tex.kit.into = v; }, 'Hand-painted textures have their shadows painted into the colour')] : []),
      tex.row(tex.key('Bake AO', false, run('Ambient occlusion', () => { const v = tex.lb!.bakeAO(tex.s.w, tex.s.h, 96); tex.kit.into === 'ao' && tex.s.maps.includes('ao') ? tex.bakeLayer('AO (baked)', v, 'normal', 1, 'ao') : tex.bakeLayer('AO (baked)', v, 'multiply', 0.85); }), 'Contact shadow: creases and tucked-away parts darken (96 directions)'),
        tex.key('Bake edges', false, run('Edges and cavities', () => tex.bakeLayer('Edges (baked)', tex.curvNow(tex.lb!), 'overlay', 0.7)), 'Curvature: edges lighten, cavities darken (overlay)')),
      n('Edge strength', 'curvStrength', 0.2, 8, 0.1, 'How strongly the edges show'),
      tex.row(tex.key('Bake top-down light', false, run('Top-down light', () => tex.bakeLayer('Top-down (baked)', bakeGradient(tex.lb!.bakePositions(tex.s.w, tex.s.h), tex.s.w, tex.s.h, tex.kit.low, tex.kit.high), 'overlay', 0.8)), 'Darker at the feet, lighter at the top: the classic hand-painted gradient'),
        tex.key('Bake the light box\'s light', false, run('Painted light', () => { const d = tex.lb!.sunDir(); tex.bakeLayer('Light (baked)', paintedLight(tex.lb!.bakeNormals(tex.s.w, tex.s.h), tex.s.w, tex.s.h, [d.x, d.y, d.z], tex.kit.wrap, tex.kit.steps), 'softlight', 0.9); }), 'The light box\'s sun painted into the texture (move it first with Shift+drag)')),
      n('Gradient bottom', 'low', 0, 1, 0.01, 'Shade at the bottom'), n('Gradient top', 'high', 0, 1, 0.01, 'Shade at the top'),
      n('Light wrap', 'wrap', 0, 1, 0.05, 'Softer light that wraps round the form'), n('Light steps (0 smooth)', 'steps', 0, 8, 1, 'Cel-style bands of shade'),
      tex.colourIn('Worn edge colour', tex.kit.wearColour, (c) => { tex.kit.wearColour = c; }, 'What shows through on worn edges (bare wood, metal, primer)'),
      n('Wear', 'wear', 0, 1, 0.01, 'How much is worn'), n('Break-up', 'breakup', 0, 1, 0.01, 'Noise that breaks up the wear'), n('Wear seed', 'seed', 1, 99, 1, 'A different random wear'),
      tex.row(tex.key('Make worn edges', false, run('Worn edges', () => {
        const v = edgeWear(tex.curvNow(tex.lb!), tex.s.w, tex.s.h, tex.kit.wear, tex.kit.breakup, tex.kit.seed);
        tex.step('Worn edges'); const L = newLayer(tex.s, 'Worn edges', 'fill'); L.fill = { color: tex.kit.wearColour.slice() }; L.mask = new Plane(tex.s.w, tex.s.h, 2, tex.s.bits); L.mask.fromFloat(v);
        tex.s.layers.splice(tex.s.layers.findIndex((x) => x.id === tex.cur) + 1, 0, L); tex.cur = L.id; L.ver = nv(); tex.dropComp(); tex.refreshAll();
      }), 'A fill layer of the worn colour, masked to the edges. Paint its mask (Edit mask) to add or take away wear.', 'red')));
  }
}
