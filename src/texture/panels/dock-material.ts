// TEXTURE panel, dock-material
// Owns the Material bench: photo to PBR maps.
import { MAT_DEFAULT, makeMaterial, BAND_RADII } from '../material';
import { FILTERS } from '../filters';
import { MapId, MAPS, newLayer, planeOf, nv } from '../set';
import { Ctx } from './context';

export function dockMaterialPanel(tex: Ctx) {
  Object.assign(tex, { setPhoto, loadPhoto, metalFrom, makeMat, buildMat });
  tex.mo = { ...MAT_DEFAULT, bands: MAT_DEFAULT.bands.slice() };

  tex.photo = null;
  tex.matLayer = 0;
  tex.pickMetal = false;
  tex.matReport = [];
  tex.seamFirst = false;

  function setPhoto(rgba: Float32Array, name: string) { tex.photo = { rgba, name }; tex.buildMat(); tex.status(`${name} is on the bench: press Make the material, then fine-tune and press it again.`); }

  async function loadPhoto(f: File) {
    const bm = await createImageBitmap(f), c = document.createElement('canvas'); c.width = tex.s.w; c.height = tex.s.h;
    const q = c.getContext('2d')!; q.imageSmoothingQuality = 'high';
    const k = Math.max(tex.s.w / bm.width, tex.s.h / bm.height); q.drawImage(bm, (tex.s.w - bm.width * k) / 2, (tex.s.h - bm.height * k) / 2, bm.width * k, bm.height * k); // fill the sheet, crop the rest
    const d = q.getImageData(0, 0, tex.s.w, tex.s.h).data, f2 = new Float32Array(d.length); for (let i = 0; i < d.length; i++) f2[i] = d[i] / 255;
    tex.setPhoto(f2, f.name);
  }

  function metalFrom(x: number, y: number) {
    tex.pickMetal = false; const xi = Math.floor(x), yi = Math.floor(y); if (!tex.photo || xi < 0 || yi < 0 || xi >= tex.s.w || yi >= tex.s.h) return;
    const i = (yi * tex.s.w + xi) * 4; tex.mo.metalColour = [tex.photo.rgba[i], tex.photo.rgba[i + 1], tex.photo.rgba[i + 2]]; tex.buildMat(); tex.makeMat();
  }

  function makeMat() {
    if (!tex.photo) { tex.status('Load a photo first (or use the colour you painted).', true); return; }
    tex.status('Working out the maps…');
    let src = tex.photo.rgba;
    if (tex.seamFirst) { const sf = FILTERS.find((f) => f.id === 'seamless')!; src = sf.run(src, tex.s.w, tex.s.h, 4, { width: 20, dir: 0 }, { fg: tex.ui.fg, bg: tex.ui.bg, wrap: true, seed: 1 }); }
    const out = makeMaterial(src, tex.s.w, tex.s.h, tex.mo, tex.s.tile !== 'none' || tex.seamFirst);
    let L = tex.s.layers.find((x) => x.id === tex.matLayer);
    tex.step(L ? 'Remade the material' : 'Material from a photo');
    const want: MapId[] = ['color', 'height', 'rough', 'ao', ...(tex.mo.metalColour ? ['metal' as MapId] : [])];
    tex.s.maps = MAPS.map((m) => m.id).filter((id) => tex.s.maps.includes(id) || want.includes(id));
    if (!L) { L = newLayer(tex.s, `Material: ${tex.photo.name.replace(/\.[^.]+$/, '')}`); tex.s.layers.splice(tex.s.layers.findIndex((x) => x.id === tex.cur) + 1, 0, L); tex.matLayer = L.id; }
    tex.cur = L.id; L.maps = {};
    planeOf(tex.s, L, 'color').fromFloat(out.color); planeOf(tex.s, L, 'height').fromFloat(out.height); planeOf(tex.s, L, 'rough').fromFloat(out.rough); planeOf(tex.s, L, 'ao').fromFloat(out.ao);
    if (tex.mo.metalColour) planeOf(tex.s, L, 'metal').fromFloat(out.metal);
    L.ver = nv(); tex.matReport = out.report; tex.dropComp(); tex.refreshAll();
    tex.status('Material made. Look at Lit or the light box (Full PBR), change any setting and press Make again: it replaces the same layer.');
  }

  function buildMat() {
    const n = (label: string, get: () => number, put: (v: number) => void, min: number, max: number, st: number, help: string) => tex.slider({ label, min, max, step: st, get, put, help });
    tex.fill(tex.matBox,
      tex.row(tex.key('Load photo…', false, () => tex.pickFile('image/*', tex.loadPhoto), 'A photo of a surface (brick, wood, plaster, metal...), taken flat-on in even light. It fills the sheet.', 'red'),
        tex.key('Use my painted colour', false, () => tex.setPhoto(tex.compOf('color').slice(), 'Painted colour'), 'Make height, roughness and AO from the colour you painted')),
      tex.el('div', { class: 'small' }, tex.photo ? `On the bench: ${tex.photo.name}` : 'Nothing on the bench yet.'),
      tex.tick('Make it tile first', tex.seamFirst, (v) => { tex.seamFirst = v; }, 'Blend the photo\'s edges so it repeats without a seam'),
      n('De-light', () => tex.mo.delight, (v) => { tex.mo.delight = v; }, 0, 1, 0.05, 'Take out the light and shade the photo was taken in, so your game lights it instead'),
      tex.el('div', { class: 'small' }, 'Height detail, fine to broad (Materialize\'s seven levels):'),
      ...tex.mo.bands.map((_, b) => n(`${BAND_RADII[b]} px`, () => tex.mo.bands[b], (v) => { tex.mo.bands[b] = v; }, 0, 2, 0.05, b < 2 ? 'Fine grain and cracks' : b < 5 ? 'Bricks, planks, stones' : 'Big shapes (often the photo\'s lighting: keep low)')),
      n('Height contrast', () => tex.mo.heightContrast, (v) => { tex.mo.heightContrast = v; }, 0.1, 4, 0.05, 'How deep the bumps go'),
      n('Height level', () => tex.mo.heightBias, (v) => { tex.mo.heightBias = v; }, -0.5, 0.5, 0.01, 'Raise or lower everything'),
      tex.tick('Dark is high (invert)', tex.mo.invertHeight, (v) => { tex.mo.invertHeight = v; }, 'For surfaces where the raised parts are darker'),
      n('AO spread', () => tex.mo.aoSpread, (v) => { tex.mo.aoSpread = v; }, 1, 64, 1, 'How far contact shadow reaches'), n('AO strength', () => tex.mo.aoStrength, (v) => { tex.mo.aoStrength = v; }, 0, 2, 0.05, 'How dark the creases get'),
      n('Roughness', () => tex.mo.roughBase, (v) => { tex.mo.roughBase = v; }, 0, 1, 0.01, 'Overall: 0 glossy, 1 matt'), n('Rougher where darker', () => tex.mo.roughFromLight, (v) => { tex.mo.roughFromLight = v; }, -1, 1, 0.05, 'Dirt and crevices rougher (negative: the other way)'),
      n('Roughness contrast', () => tex.mo.roughContrast, (v) => { tex.mo.roughContrast = v; }, 0, 4, 0.05, 'Spread of the roughness'),
      n('Worn edges', () => tex.mo.edgeStrength, (v) => { tex.mo.edgeStrength = v; }, 0, 1, 0.05, 'Lighten the raised edges a little in the colour'),
      tex.row(tex.key(tex.mo.metalColour ? 'Metal colour ✓' : 'Pick metal colour', tex.pickMetal, () => { if (!tex.photo) return; tex.pickMetal = true; tex.ui.shown = 'color'; tex.status('Click a metal part of the photo on the flat texture.'); tex.buildMat(); }, 'Click the metal in the photo: everything that colour becomes metal'),
        ...(tex.mo.metalColour ? [tex.key('No metal', false, () => { tex.mo.metalColour = null; tex.buildMat(); })] : [])),
      ...(tex.mo.metalColour ? [n('Metal tolerance', () => tex.mo.metalTolerance, (v) => { tex.mo.metalTolerance = v; }, 0, 0.6, 0.01, 'How alike a colour must be'), n('Metal softness', () => tex.mo.metalSoft, (v) => { tex.mo.metalSoft = v; }, 0, 0.3, 0.01, 'Soft edge (keep it small: real metal is all or nothing)')] : []),
      tex.row(tex.key('Make the material', false, tex.makeMat, 'Make or remake the maps on one layer', 'red'), tex.key('Defaults', false, () => { Object.assign(tex.mo, { ...MAT_DEFAULT, bands: MAT_DEFAULT.bands.slice() }); tex.buildMat(); })),
      ...tex.matReport.map((r) => tex.el('div', { class: 'small' }, '• ' + r)));
  }
}
