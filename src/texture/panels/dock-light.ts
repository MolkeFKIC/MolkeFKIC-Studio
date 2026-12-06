// TEXTURE panel, dock-light
// Owns the Light box (3D): lighting, split view and the model shape.
import { MapId } from '../set';
import { finalNormal } from '../maps';
import { eraById, applyEra } from '../era';
import { LightBox } from '../lightbox';
import type { Stroke } from '../brush';
import { UNITY_PRESET, threeIntensity, unitySun, viewsFor, loadHdrFile, type ViewKind } from '../hdr';
import { findTemplate } from '../templates';
import { Ctx } from './context';

export function dockLightPanel(tex: Ctx) {
  let skyName = '';   // not saved with the project: a sky and the wire view are a look, not part of the texture
  Object.assign(tex, { lightMaps, shapeForSet, buildLight, applySplit });
  function lightMaps() {
    const n = tex.s.w * tex.s.h, has = (m: MapId) => tex.s.maps.includes(m);
    const view = tex.lb?.view ?? 'lit', pbr = tex.ui.lighting === 'pbr' || tex.ui.lighting === 'lambert' || view === 'normal';
    const normal = pbr && (has('height') || has('normal')) ? (tex.nrm ??= finalNormal(tex.s, { height: has('height') ? tex.compOf('height') : undefined, normal: has('normal') ? tex.compOf('normal') : undefined })) : null;
    let orm: Float32Array | null = null;
    if (tex.ui.lighting === 'pbr' || view === 'ao' || view === 'rough' || view === 'metal') {
      const ao = has('ao') ? tex.compOf('ao') : null, ro = has('rough') ? tex.compOf('rough') : null, me = has('metal') ? tex.compOf('metal') : null;
      orm = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { const j = i * 4; orm[j] = ao ? ao[j] : 1; orm[j + 1] = ro ? ro[j] : tex.s.base.rough![0]; orm[j + 2] = me ? me[j] : tex.s.base.metal![0]; orm[j + 3] = 1; }
    }
    let emit: Float32Array | null = null;
    if (has('emit')) { const e = tex.compOf('emit'); emit = new Float32Array(n * 4); for (let i = 0; i < n * 4; i += 4) { const a = e[i + 3]; emit[i] = e[i] * a; emit[i + 1] = e[i + 1] * a; emit[i + 2] = e[i + 2] * a; emit[i + 3] = 1; } }
    const era = eraById(tex.s.era);
    return { w: tex.s.w, h: tex.s.h, tile: tex.s.tile !== 'none', point: tex.ui.exp.filter === 'point', color: era && tex.eraView ? (tex.eraCache ??= applyEra(tex.compOf('color'), tex.s.w, tex.s.h, era).rgba) : tex.compOf('color'), normal, orm, emit };
  }

  try {
    tex.lb = new LightBox(tex.canvas3, {
      maps: tex.lightMaps,
      begin: (x, y) => { const st = tex.beginStroke(x, y, 1, false, false) as Stroke | null; if (st) tex.status(`Painting on the model: ${tex.brush.name}. Right-drag turns it, Shift+drag moves the light.`); return st; },
      flush: () => tex.flushStroke(), end: () => tex.endStroke(), brush: () => tex.brush, status: tex.status, painting: () => tex.ui.tool === 'brush',
    });
    tex.lb.lightAz = tex.ui.lbAz; tex.lb.lightEl = tex.ui.lbEl; tex.lb.lightPower = tex.ui.lightPower; tex.lb.envPower = tex.ui.envPower; tex.lb.setLighting(tex.ui.lighting); tex.lb.placeSun();
  } catch (e) { tex.lb = null; tex.canvas3.hidden = true; tex.status(`The light box could not start (${(e as Error).message}).`, true); }

  function shapeForSet() { const t = findTemplate(tex.s.template); if (!tex.lb) return; if (tex.model) tex.lb.setModel(tex.model.root); else tex.lb.setShape(!t || t.shape === 'model' ? 'cube' : t.shape); }

  tex.shape3 = 'auto';

  /** The Unity-style preset, or back to the plain light. Same numbers go to the sliders, so they stay in step. */
  function applyPreset(unity: boolean) {
    const L = tex.lb!, u = UNITY_PRESET, sun = unitySun(u.sunPitch, u.sunYaw);
    tex.ui.lighting = unity ? u.lighting : tex.ui.lighting;
    L.lightAz = tex.ui.lbAz = unity ? sun.az : 135; L.lightEl = tex.ui.lbEl = unity ? sun.el : 40;
    L.lightPower = tex.ui.lightPower = unity ? threeIntensity(u.unityIntensity) : 1.6; L.envPower = tex.ui.envPower = unity ? u.envPower : 0.6;
    L.setSunColor(unity ? u.sunColor : 0xffffff); L.setTone(unity ? u.tone : 'none');
    L.setLighting(tex.ui.lighting); L.setSky(unity ? u.sky : 'room'); L.setSkyTurn(0, unity); L.placeSun(); L.upload(); tex.saveUi(); tex.buildLight();
    tex.status(unity ? 'Unity look: sun at 50 degrees, warm white, Unity-default sky, Full PBR. It is a preview only.' : 'Plain light: the old grey room.');
  }
  function importSky() {
    tex.pickFile('.hdr', (f) => { loadHdrFile(f).then((t) => { tex.lb?.setSky('custom', t); tex.lb?.setSkyTurn(tex.lb.skyTurnDeg, true); skyName = f.name; tex.buildLight(); tex.status(`Sky loaded: ${f.name}.`); }, (e) => tex.status((e as Error).message, true)); });
  }

  function buildLight() {
    tex.lightBox.hidden = !tex.lb;
    if (!tex.lb) return;
    const L = tex.lb;
    tex.applySplit();
    if (!viewsFor(tex.s.maps).some(([id]) => id === L.view)) { L.setView('lit'); L.upload(); }   // the set lost the map this view showed
    tex.fill(tex.lightBox,
      tex.select('Show', [['2d', 'Flat texture only'], ['split', 'Texture and model side by side'], ['3d', 'Model only']], tex.ui.split, (v) => { tex.ui.split = v; tex.saveUi(); tex.applySplit(); }, 'The light box shows your model (or a test shape) wearing the texture as you paint'),
      tex.select('Lighting', [['unlit', 'Unlit (hand-painted, as painted)'], ['lambert', 'Simple light (colour + bumps)'], ['pbr', 'Full PBR (like Unity URP Lit)']], tex.ui.lighting, (v) => { tex.ui.lighting = v; tex.saveUi(); L.setLighting(v); L.upload(); tex.buildLight(); }, 'Unlit shows exactly the colours you painted, like a hand-painted game. PBR uses every map.'),
      tex.select('Shape', [['auto', tex.model ? `Your model (${tex.model.name})` : 'From the template'], ['cube', 'Cube'], ['sphere', 'Ball'], ['cylinder', 'Cylinder'], ['wall', 'Wall (2 x 2 tiles)'], ['plane', 'Floor (2 x 2 tiles)']], tex.shape3, (v) => { tex.shape3 = v; if (v === 'auto') tex.shapeForSet(); else L.setShape(v as 'cube'); L.upload(); }, 'What wears the texture'),
      tex.select('View', viewsFor(tex.s.maps).map(([id, name]) => [id, name] as [ViewKind, string]), L.view, (v) => { L.setView(v); L.upload(); tex.buildLight(); }, 'Look at one map alone, with no light on it: the colour, the normal map, AO, roughness, metal or emission'),
      tex.tick('Wireframe on the model', L.wire, (v) => L.setWire(v), 'Draw every edge of the model over the surface (the 2D picture has its own Wireframe button)'),
      tex.row(tex.key('Unity look', false, () => applyPreset(true), 'Sun, sky, reflections and tone mapping set like a new Unity scene'), tex.key('Plain light', false, () => applyPreset(false), 'Back to the grey room and the old sun')),
      ...(tex.ui.lighting !== 'unlit' ? [
        tex.select('Sky', [['room', 'Grey room'], ['unity', 'Unity default sky'], ['custom', skyName ? `Your picture (${skyName})` : 'Your picture (none loaded)']] as ['room' | 'unity' | 'custom', string][], L.sky, (v) => { if (v === 'custom' && !skyName) { importSky(); tex.buildLight(); return; } L.setSky(v); L.upload(); tex.buildLight(); }, 'What lights and shines on the model. Reflections need it (metals).'),
        tex.row(tex.key('Import sky (.hdr)', false, importSky, 'Use your own Radiance .hdr picture as the sky')),
        tex.slider({ label: 'Sky turn', min: -180, max: 180, step: 5, get: () => L.skyTurnDeg, put: (v) => L.setSkyTurn(v), help: 'Turn the sky round the model. Moves the reflections and the ambient light.' }),
        tex.tick('Show the sky behind', L.showSky, (v) => L.setSkyTurn(L.skyTurnDeg, v), 'Draw the sky as the backdrop (off: dark grey)'),
        tex.slider({ label: 'Light direction', min: -180, max: 360, step: 5, get: () => L.lightAz, put: (v) => { L.lightAz = tex.ui.lbAz = v; L.placeSun(); tex.saveUi(); }, help: 'Turn the light round the model (or Shift+drag on the model)' }),
        tex.slider({ label: 'Light height', min: -80, max: 89, step: 1, get: () => L.lightEl, put: (v) => { L.lightEl = tex.ui.lbEl = v; L.placeSun(); tex.saveUi(); }, help: 'Low light shows the bumps' }),
        tex.slider({ label: 'Light strength', min: 0, max: 8, step: 0.1, get: () => L.lightPower, put: (v) => { L.lightPower = tex.ui.lightPower = v; L.placeSun(); tex.saveUi(); }, help: 'The sun' }),
        tex.slider({ label: 'Room light', min: 0, max: 3, step: 0.05, get: () => L.envPower, put: (v) => { L.envPower = tex.ui.envPower = v; L.placeSun(); tex.saveUi(); }, help: 'Light and reflections from the room around (metals need it)' })] : []),
      tex.el('div', { class: 'hint' }, 'With the Brush tool, paint straight onto the model: the paint follows the surface across UV seams and skips the far side. Right-drag turns, middle-drag moves, wheel zooms, Shift+drag moves the light. Smudge, blur and sharpen paint where you click on the sheet.'));
  }

  function applySplit() {
    const on = !!tex.lb;
    tex.canvas.hidden = tex.ui.split === '3d' && on; tex.canvas3.hidden = tex.ui.split === '2d' || !on;
    tex.monitor.classList.toggle('tex-split', tex.ui.split === 'split' && on);
    tex.lb?.setMouse(); tex.draw(); tex.lb?.draw();
  }
}
