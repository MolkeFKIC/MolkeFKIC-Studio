// TEXTURE panel, layers
// Owns the Layers box: rows, masks, blend, add and merge.
import { Layer, MapId, AdjustKind, BLENDS, nv, mapInfo, forkLayer, newLayer, planeOf, isMaterialLayer, workflowOf, setWorkflow, scaleLayer, cropLayer, applyMask, Workflow } from '../set';
import { rgbHex, hexRgb, composite, bakeMaterialLayer } from '../composite';
import { LayerRow, layerList } from '../../ui/layerlist';
import { Plane } from '../plane';
import { Ctx } from './context';

export function layersPanel(tex: Ctx) {
  Object.assign(tex, { refreshLayers, buildLayers, addLayer, mergeDown });
  tex.layerUi = null;
  let scalePct = 50, crop = { x: 0, y: 0, w: 0, h: 0 }, cropFor = '', smoothScale = true;
  const num = (label: string, get: () => number, put: (v: number) => void, help: string) => tex.el('label', { class: 'f', title: help }, label,
    Object.assign(tex.el('input', { type: 'number', value: String(get()), style: 'width:64px' }) as HTMLInputElement, { onchange: (e: Event) => put(+(e.target as HTMLInputElement).value || 0) }));
  /** The Painted view shows material layers as locked pictures; the Materials view gives them back. */
  function switchWorkflow(w: Workflow) {
    if (tex.s.workflow === w) return;
    tex.step(w === 'painted' ? 'Painted view' : 'Materials view');
    setWorkflow(tex.s, w); tex.editMask = false; tex.dropComp(); tex.refreshAll();
    tex.status(w === 'painted' ? 'Painted: material layers are locked pictures. Nothing was changed or lost; switch back to Materials to edit them.' : 'Materials: every layer is editable again.');
  }

  function refreshLayers() { tex.layerUi?.update(); tex.buildSet(); }

  function buildLayers() {
    const thumbOf = (L: Layer) => ({ ver: () => L.ver, draw: (q: CanvasRenderingContext2D, w: number, h: number) => {
      const m: MapId = L.kind === 'paint' ? (L.maps[tex.ui.shown as MapId] ? tex.ui.shown as MapId : (Object.keys(L.maps)[0] as MapId)) : 'color';
      const P = L.kind === 'paint' ? L.maps[m] : null; if (!P) { q.fillStyle = L.kind === 'fill' ? rgbHex(L.fill?.color ?? [0.5, 0.5, 0.5]) : '#777'; q.fillRect(0, 0, w, h); if (L.kind === 'adjust') { q.fillStyle = '#fff'; q.fillText('ADJ', 4, h / 2 + 4); } return; }
      const d = q.createImageData(w, h), px = new Float32Array(4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { P.px(Math.floor(x * tex.s.w / w), Math.floor(y * tex.s.h / h), px); const i = (y * w + x) * 4;
        if (P.c === 2) { d.data[i] = d.data[i + 1] = d.data[i + 2] = px[0] * 255; d.data[i + 3] = px[1] * 255; } else { d.data[i] = px[0] * 255; d.data[i + 1] = px[1] * 255; d.data[i + 2] = px[2] * 255; d.data[i + 3] = px[3] * 255; } }
      q.putImageData(d, 0, 0);
    } });
    const rows: LayerRow[] = [...tex.s.layers].reverse().map((L) => ({
      id: L.id, label: () => `${L.name}${L.mask ? ' ◐' : ''}${L.clip ? ' ↳' : ''}${L.readOnly ? ' (picture)' : ''}${L.id === tex.cur && tex.editMask ? ' (mask)' : ''}`, help: `${L.readOnly ? 'Material layer, shown as a read-only picture in the Painted view' : L.kind === 'paint' ? 'Paint layer' : L.kind === 'fill' ? 'Fill layer' : 'Adjustment layer'}: click to work on it`,
      on: L.id === tex.cur,
      visible: { get: () => L.visible, set: (v) => { tex.step(v ? 'Showed a layer' : 'Hid a layer'); L.visible = v; tex.dropComp(); tex.draw(); } },
      locked: { get: () => L.locked, toggle: () => { if (!L.readOnly) L.locked = !L.locked; }, help: L.readOnly ? 'Locked by the Painted view. Switch to Materials to edit this layer.' : 'Lock: stop painting on this layer' },
      thumb: thumbOf(L),
      move: (dir) => { const i = tex.s.layers.indexOf(L), j = i + dir; if (j < 0 || j >= tex.s.layers.length) return; tex.step('Moved a layer'); tex.s.layers.splice(i, 1); tex.s.layers.splice(j, 0, L); tex.dropComp(); },
    }));
    tex.layerUi = layerList(rows, { pick: (id) => { if (id !== null) { if (id !== tex.cur) tex.editMask = false; tex.cur = id; } }, changed: () => { tex.buildLayers(); tex.draw(); tex.persist(); }, idle: () => !tex.painting });
    const L = tex.layer();
    const adjParams: Record<AdjustKind, [string, string, number, number, number][]> = {
      levels: [['inLo', 'In black', 0, 1, 0], ['inHi', 'In white', 0, 1, 1], ['gamma', 'Gamma', 0.1, 4, 1], ['outLo', 'Out black', 0, 1, 0], ['outHi', 'Out white', 0, 1, 1]],
      hsl: [['hue', 'Hue', -180, 180, 0], ['sat', 'Saturation', -1, 1, 0], ['light', 'Lightness', -1, 1, 0]],
      brightness: [['bright', 'Brightness', -1, 1, 0], ['contrast', 'Contrast', -1, 2, 0]],
      balance: [['sr', 'Shadows red', -0.5, 0.5, 0], ['sg', 'Shadows green', -0.5, 0.5, 0], ['sb', 'Shadows blue', -0.5, 0.5, 0], ['mr', 'Mids red', -0.5, 0.5, 0], ['mg', 'Mids green', -0.5, 0.5, 0], ['mb', 'Mids blue', -0.5, 0.5, 0], ['hr', 'Highs red', -0.5, 0.5, 0], ['hg', 'Highs green', -0.5, 0.5, 0], ['hb', 'Highs blue', -0.5, 0.5, 0]],
      invert: [], desaturate: [], threshold: [['level', 'Level', 0, 1, 0.5]], posterise: [['levels', 'Levels', 2, 32, 4]],
      exposure: [['stops', 'Stops', -4, 4, 0]], vibrance: [['amount', 'Amount', -1, 1, 0]], tint: [['density', 'Density', 0, 1, 0.25]], gradmap: [], curves: [['q1', 'Darks', 0, 1, 0.25], ['q2', 'Mids', 0, 1, 0.5], ['q3', 'Lights', 0, 1, 0.75]],
    };
    const ADJ: [AdjustKind, string][] = [['levels', 'Levels'], ['curves', 'Curves'], ['hsl', 'Hue / saturation'], ['brightness', 'Brightness / contrast'], ['balance', 'Colour balance'], ['exposure', 'Exposure'], ['vibrance', 'Vibrance'], ['tint', 'Photo filter (tint)'], ['gradmap', 'Gradient map'], ['desaturate', 'Black and white'], ['invert', 'Invert'], ['threshold', 'Threshold'], ['posterise', 'Posterise']];
    const settings: Node[] = [
      tex.el('label', { class: 'f' }, 'Name', Object.assign(tex.el('input', { type: 'text', value: L.name }) as HTMLInputElement, { onchange: (e: Event) => { L.name = (e.target as HTMLInputElement).value; tex.layerUi?.update(); tex.persist(); } })),
      tex.slider({ label: 'Opacity', min: 0, max: 1, step: 0.01, get: () => L.opacity, put: (v) => { tex.hist.once('Layer opacity'); L.opacity = v; tex.dropComp(); tex.draw(); }, help: 'How much this layer shows' }),
      tex.select('Blend', BLENDS, L.blend, (v) => { tex.step('Layer blend'); L.blend = v; tex.dropComp(); tex.draw(); }, 'How the layer mixes with the layers under it'),
      tex.row(tex.tick('Clip to layer below', L.clip, (v) => { tex.step('Clip'); L.clip = v; tex.dropComp(); tex.buildLayers(); tex.draw(); }, 'Only shows where the layer under it is painted (clipping mask)'),
        tex.tick('Edit mask', tex.editMask, (v) => { tex.editMask = v; if (v && !L.mask) { tex.step('Added a mask'); L.mask = Plane.filled(tex.s.w, tex.s.h, 2, tex.s.bits, [1, 1]); } tex.buildLayers(); tex.status(v ? 'Painting the mask: white shows the layer, black hides it. The eraser hides.' : 'Painting the layer.'); }, 'Paint the layer\'s mask instead of the layer')),
    ];
    if (L.readOnly) { settings.length = 0; settings.push(tex.el('div', { class: 'hint' }, 'A material layer, shown as a locked picture in the Painted view. Use "Make picture copy" to get a paintable copy, or switch to Materials to edit it.')); }
    else if (L.kind === 'adjust' && L.adjust) {
      const A = L.adjust;
      settings.push(tex.select('Adjustment', ADJ, A.kind, (v) => { tex.step('Adjustment'); A.kind = v; A.p = {}; for (const [k, , , , d] of adjParams[v]) A.p[k] = d; if (v === 'gradmap') A.colours = [rgbHex(tex.ui.bg), rgbHex(tex.ui.fg)]; if (v === 'tint') A.colours = [rgbHex(tex.ui.fg)]; L.ver = nv(); tex.dropComp(); tex.buildLayers(); tex.draw(); }));
      for (const [k, label, mn, mx, d] of adjParams[A.kind]) settings.push(tex.slider({ label, min: mn, max: mx, step: (mx - mn) / 200, get: () => A.p[k] ?? d, put: (v) => { tex.hist.once(`Adjust ${label}`); A.p[k] = v; L.ver = nv(); tex.comp.color = undefined; tex.nrm = tex.lit = null; tex.imgData && tex.paintImg(); tex.draw(); }, help: label, commit: () => tex.persist() }));
      if (A.kind === 'gradmap' || A.kind === 'tint') settings.push(tex.row(...(A.colours ?? []).map((c, i) => tex.colourIn(A.kind === 'tint' ? 'Colour' : i ? 'Lights' : 'Darks', hexRgb(c), (v) => { A.colours![i] = rgbHex(v); L.ver = nv(); tex.comp.color = undefined; tex.paintImg(); tex.draw(); }))));
    }
    if (!L.readOnly && L.kind === 'fill' && L.fill) {
      const F = L.fill;
      for (const m of tex.s.maps) {
        const v = F[m];
        settings.push(tex.row(tex.tick(mapInfo(m).short, !!v, (on) => { tex.step('Fill layer'); if (on) F[m] = m === 'color' ? [...tex.ui.fg] : m === 'emit' ? [...tex.ui.emit] : m === 'normal' ? [0.5, 0.5, 1] : [tex.values()[m]![0]]; else delete F[m]; L.ver = nv(); tex.dropComp(); tex.buildLayers(); tex.draw(); }, `This fill layer sets ${mapInfo(m).name}`),
          ...(v ? [mapInfo(m).c === 4 ? tex.colourIn('', v, (c) => { F[m] = c; L.ver = nv(); tex.comp[m] = undefined; tex.nrm = tex.lit = null; tex.paintImg(); tex.draw(); }) : tex.slider({ label: '', min: 0, max: 1, step: 0.01, get: () => v[0], put: (x) => { tex.hist.once('Fill value'); v[0] = x; L.ver = nv(); tex.comp[m] = undefined; tex.nrm = tex.lit = null; tex.paintImg(); tex.draw(); }, help: mapInfo(m).help })] : [])));
      }
    }
    if (cropFor !== `${tex.s.w}x${tex.s.h}`) { crop = { x: 0, y: 0, w: 0, h: 0 }; cropFor = `${tex.s.w}x${tex.s.h}`; }
    const wf = workflowOf(tex.s), painted = wf === 'painted';
    const imageOps = L.kind === 'paint' && !L.readOnly ? [
      tex.row(num('Scale %', () => scalePct, (v) => { scalePct = Math.min(1000, Math.max(1, v)); }, 'How big this layer becomes: 50 halves it, 200 doubles it. Other layers and the mask stay put.'),
        tex.tick('Smooth', smoothScale, (v) => { smoothScale = v; }, 'Off keeps hard pixels (pixel art)'),
        tex.key('Scale layer', false, () => { tex.step('Scaled a layer'); const k = scalePct / 100; scaleLayer(L, k, k, tex.s.w / 2, tex.s.h / 2, smoothScale); tex.dropComp(); tex.refreshAll(); }, 'Scale this layer only, about the middle of the sheet')),
      tex.row(num('X', () => crop.x, (v) => { crop.x = v; }, 'Left edge of the part to keep, in pixels'), num('Y', () => crop.y, (v) => { crop.y = v; }, 'Top edge'),
        num('W', () => crop.w || tex.s.w, (v) => { crop.w = v; }, 'Width to keep'), num('H', () => crop.h || tex.s.h, (v) => { crop.h = v; }, 'Height to keep'),
        tex.key('Crop layer', false, () => { const x = Math.max(0, Math.min(tex.s.w - 1, Math.round(crop.x))), y = Math.max(0, Math.min(tex.s.h - 1, Math.round(crop.y)));
          const w = Math.round(crop.w || tex.s.w), h = Math.round(crop.h || tex.s.h);
          if (w < 1 || h < 1) { tex.status('Width and height must be at least 1 pixel.', true); return; }
          tex.step('Cropped a layer'); cropLayer(L, { x, y, w: Math.min(w, tex.s.w - x), h: Math.min(h, tex.s.h - y) }); tex.dropComp(); tex.refreshAll(); }, 'Keep only this rectangle of this layer; the rest becomes see-through')),
    ] : [];
    tex.fill(tex.layerBox, tex.layerUi.el,
      tex.row(tex.key('Painted', painted, () => switchWorkflow('painted'), 'One layer stack, two views. Painted shows material layers as locked pictures.'), tex.key('Materials', !painted, () => switchWorkflow('materials'), 'Fill, adjustment and generator layers stay fully editable')),
      tex.row(tex.key('+ Paint', false, () => tex.addLayer('paint'), 'New empty paint layer above this one'),
        ...(painted ? [] : [tex.key('+ Fill', false, () => tex.addLayer('fill'), 'A layer that sets a value everywhere (colour, roughness, metal...): shape it with its mask. The Substance way of working.'),
          tex.key('+ Adjust', false, () => tex.addLayer('adjust'), 'Levels, curves, hue, colour balance...: changes everything under it, never destroys it')])),
      tex.row(tex.key('Duplicate', false, () => { tex.step('Duplicated a layer'); const n = forkLayer(L, true); n.name = `${L.name} copy`; tex.s.layers.splice(tex.s.layers.indexOf(L) + 1, 0, n); tex.cur = n.id; tex.dropComp(); tex.refreshAll(); }),
        tex.key('Merge down', false, tex.mergeDown, 'Merge this layer into the one under it'), tex.key('Delete', false, () => { if (tex.s.layers.length < 2) return; tex.step('Deleted a layer'); const i = tex.s.layers.indexOf(L); tex.s.layers.splice(i, 1); tex.cur = tex.s.layers[Math.max(0, i - 1)].id; tex.editMask = false; tex.dropComp(); tex.refreshAll(); }, 'Delete this layer (Ctrl+Z brings it back)', 'red')),
      ...(L.readOnly ? [] : [
      tex.row(tex.key(L.mask ? 'Invert mask' : 'Add mask', false, () => { tex.step(L.mask ? 'Inverted the mask' : 'Added a mask'); if (!L.mask) L.mask = Plane.filled(tex.s.w, tex.s.h, 2, tex.s.bits, [1, 1]); else { const f = L.mask.toFloat(); for (let i = 0; i < f.length; i += 2) { f[i] = 1 - f[i]; f[i + 1] = 1; } L.mask.fromFloat(f); } L.ver = nv(); tex.dropComp(); tex.refreshAll(); }),
        ...(L.mask ? [...(L.kind === 'paint' && !L.readOnly ? [tex.key('Apply mask', false, () => { tex.step('Applied the mask'); applyMask(L); tex.editMask = false; tex.dropComp(); tex.refreshAll(); }, 'Cut the mask into the layer and remove it')] : []), tex.key('Delete mask', false, () => { tex.step('Deleted the mask'); L.mask = null; tex.editMask = false; L.ver = nv(); tex.dropComp(); tex.refreshAll(); }),
          tex.key('Mask from islands', false, () => { if (!tex.sel) { tex.status('Choose islands first (Islands tool).', true); return; } tex.step('Mask from islands'); const f = new Float32Array(tex.s.w * tex.s.h * 2); for (let i = 0; i < tex.sel.length; i++) { f[i * 2] = tex.sel[i]; f[i * 2 + 1] = 1; } L.mask!.fromFloat(f); L.ver = nv(); tex.dropComp(); tex.refreshAll(); }, 'Show this layer only on the chosen UV islands')] : []))]),
      ...imageOps,
      ...(isMaterialLayer(L) && L.kind !== 'adjust' ? [tex.row(tex.key('Make picture copy', false, () => {
        const n = bakeMaterialLayer(tex.s, L); if (!n) { tex.status('That layer cannot become a picture on its own.', true); return; }
        tex.step('Picture copy of a material layer'); L.visible = false; tex.s.layers.splice(tex.s.layers.indexOf(L) + 1, 0, n); tex.cur = n.id; tex.editMask = false; tex.dropComp(); tex.refreshAll();
      }, 'A paintable picture of this material layer, placed above it. The original stays, hidden.'))] : []),
      ...settings);
  }

  function addLayer(kind: Layer['kind']) {
    tex.step(kind === 'paint' ? 'New layer' : kind === 'fill' ? 'New fill layer' : 'New adjustment');
    const n = newLayer(tex.s, kind === 'paint' ? `Layer ${tex.s.layers.length + 1}` : kind === 'fill' ? 'Fill' : 'Adjustment', kind);
    if (kind === 'fill') { n.fill = { color: [...tex.ui.fg] }; n.mask = Plane.filled(tex.s.w, tex.s.h, 2, tex.s.bits, [0, 1]); tex.editMask = true; tex.status('Fill layer added with a black (hidden) mask: paint white on it to show the fill where you want it.'); }
    if (kind === 'adjust') n.adjust = { kind: 'hsl', p: { hue: 0, sat: 0, light: 0 } };
    tex.s.layers.splice(tex.s.layers.findIndex((x) => x.id === tex.cur) + 1, 0, n); tex.cur = n.id; if (kind !== 'fill') tex.editMask = false;
    tex.dropComp(); tex.refreshAll();
  }

  function mergeDown() {
    const L = tex.layer(), i = tex.s.layers.indexOf(L); if (i < 1) { tex.status('Nothing under this layer to merge into.', true); return; }
    const B = tex.s.layers[i - 1];
    if (L.locked || B.locked) { tex.status('A locked layer cannot be merged. Unlock it, or switch to Materials.', true); return; }
    if (B.kind !== 'paint') { tex.status('The layer below must be a paint layer.', true); return; }
    tex.step('Merged down');
    const keep = new Set([L.id, B.id]); const merged = newLayer(tex.s, B.name);
    for (const m of tex.s.maps) {
      if (!B.maps[m] && !(L.kind === 'paint' ? L.maps[m] : L.kind === 'fill' ? L.fill?.[m] : m === 'color')) continue;
      const f = new Float32Array(tex.s.w * tex.s.h * 4);
      composite(tex.s, m, f, undefined, { hide: (x) => !keep.has(x.id), noBase: true });
      const c = mapInfo(m).c, o = c === 4 ? f : new Float32Array(tex.s.w * tex.s.h * 2);
      if (c === 2) for (let k = 0; k < tex.s.w * tex.s.h; k++) { o[k * 2] = f[k * 4]; o[k * 2 + 1] = f[k * 4 + 3]; }
      planeOf(tex.s, merged, m).fromFloat(o);
    }
    tex.s.layers.splice(i - 1, 2, merged); tex.cur = merged.id; tex.editMask = false; tex.dropComp(); tex.refreshAll();
  }
}
