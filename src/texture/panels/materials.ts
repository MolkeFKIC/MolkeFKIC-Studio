// TEXTURE panel, materials
// Owns the Materials tools box: smart materials, smudge, clone, path, polygon fill, material picker, projection, quick
// mask, symmetry, levels and the anchor point. panels/viewport.ts forwards the picture's pointer events to
// `tex.matTools` and draws its guides (docs/texture/texture-materials.md).
import { Ctx } from './context';
import { hexRgb, rgbHex } from '../composite';
import { MapId, MAPS, nv, mapInfo } from '../set';
import { PaintCtx } from '../brush';
import { Pt, polygonCoverage } from '../tools/path';
import { fillPolygon, strokePath } from '../tools/fill';
import { pickMaterial, materialBrush } from '../tools/picker';
import { QuickMask } from '../tools/quickmask';
import { Levels, LEVELS_NONE, levelsLayer, autoLevels } from '../tools/levels';
import { Symmetry, SYM_MODES } from '../tools/symmetry';
import { smudgeBrush, cloneBrush } from '../tools/brushes';
import { SMART, smartById, smartDefaults, SmartOpts, applySmart, renderSmart } from '../tools/smart';
import { projectMaterial } from '../tools/projection';
import { Anchor, XFORM_NONE, Xform } from '../tools/anchor';

export type MatMode = 'none' | 'path' | 'polygon' | 'pick' | 'quickmask' | 'anchor';
/** What the picture's pointer code in viewport.ts reads and calls. */
export interface MatTools {
  mode: MatMode; pts: Pt[]; anchor: Anchor | null; qm: QuickMask | null; sym: Symmetry; smooth: number;
  /** pointer events on the flat picture, in texture pixels. Returns true when the tool used the event. */
  down: (x: number, y: number) => boolean; move: (x: number, y: number) => boolean; up: () => boolean;
  buildBox: () => HTMLFieldSetElement;
  /** Draw the path points and the quick mask over the picture (screen scale and origin from `geom`). */
  draw: (G: { sc: number; x0: number; y0: number }) => void;
}

export function materialsPanel(tex: Ctx) {
  const T: MatTools = { mode: 'none', pts: [], anchor: null, qm: null, sym: { mode: 'off', cx: 0, cy: 0, arms: 6 }, smooth: 0.6, down, move, up, buildBox, draw: drawOver };
  tex.matTools = T;
  let smartId = SMART[0].id, smartOpts: SmartOpts = smartDefaults(SMART[0]), smartSize = 512, xf: Xform = { ...XFORM_NONE }, repeat = true;
  let ovl: { qm: QuickMask; ver: number; c: HTMLCanvasElement } | null = null;
  let lv: Levels = { ...LEVELS_NONE }, lvMap: MapId | 'mask' = 'color', last: Pt | null = null;
  const box = tex.matToolsBox;
  const centre = () => ({ x: tex.s.w / 2, y: tex.s.h / 2 });
  const anchor = () => T.anchor ?? centre();
  const changed = (maps: MapId[], r?: { x: number; y: number; w: number; h: number } | null) => { tex.layer().ver = nv(); tex.dropComp(); tex.changed(maps, r ?? null); tex.refreshLayers(); tex.persist(); };

  function paintCtx(t: NonNullable<ReturnType<Ctx['target']>>): PaintCtx {
    return { set: tex.s, layer: t.L, into: t.into, values: t.vals, back: tex.ui.bg.slice(), sel: tex.ui.onlyIslands ? tex.sel : null, wrapX: tex.wrapX(), wrapY: tex.wrapY(), sample: (m) => tex.compOf(m).slice() };
  }
  function setMode(m: MatMode, hint: string) { T.mode = m; T.pts = []; tex.status(hint); buildBox(); }

  function down(x: number, y: number) {
    last = { x, y };
    if (T.mode === 'path' || T.mode === 'polygon') { T.pts.push({ x, y }); tex.draw(); return true; }
    if (T.mode === 'anchor') { T.anchor = { x, y }; T.mode = 'none'; tex.status(`Anchor point set at ${Math.round(x)}, ${Math.round(y)}.`); tex.draw(); buildBox(); return true; }
    if (T.mode === 'pick') {
      const p = pickMaterial(tex.s, Math.round(x), Math.round(y), 1), keys = Object.keys(p) as MapId[];
      tex.brush = materialBrush(tex.brush, p); tex.ui.tool = 'brush'; T.mode = 'none';
      tex.status(`Picked ${keys.map((k) => mapInfo(k).short).join(', ')}. The brush now paints that material.`); tex.buildTools(); tex.buildBrush(); buildBox(); return true;
    }
    if (T.mode === 'quickmask') { T.qm ??= new QuickMask(tex.s.w, tex.s.h); T.qm.dab(x, y, tex.brush.size / 2, tex.brush.hard); tex.draw(); return true; }
    return false;
  }
  function move(x: number, y: number) {
    if (T.mode === 'quickmask' && T.qm && last) { T.qm.line(last.x, last.y, x, y, tex.brush.size / 2, tex.brush.hard); last = { x, y }; tex.draw(); return true; }
    return false;
  }
  function up() { last = null; return false; }
  function drawOver(G: { sc: number; x0: number; y0: number }) {
    if (T.qm && (T.qm.w !== tex.s.w || T.qm.h !== tex.s.h)) { T.qm = null; T.pts = []; } // another slot or size: the old mask no longer fits
    if (T.qm) {
      if (!ovl || ovl.qm !== T.qm || ovl.ver !== T.qm.ver) { // rebuilt only when the mask changed
        const c = document.createElement('canvas'); c.width = tex.s.w; c.height = tex.s.h;
        c.getContext('2d')!.putImageData(new ImageData(Uint8ClampedArray.from(T.qm.overlay(), (v) => v * 255), c.width, c.height), 0, 0);
        ovl = { qm: T.qm, ver: T.qm.ver, c };
      }
      tex.g.imageSmoothingEnabled = false; tex.g.drawImage(ovl.c, G.x0, G.y0, ovl.c.width * G.sc, ovl.c.height * G.sc);
    }
    if (!T.pts.length) return;
    tex.g.strokeStyle = 'rgba(0,255,17,0.9)'; tex.g.fillStyle = 'rgba(228,6,162,0.95)'; tex.g.lineWidth = 1.5;
    tex.g.beginPath(); T.pts.forEach((p, i) => { const x = G.x0 + p.x * G.sc, y = G.y0 + p.y * G.sc; if (i) tex.g.lineTo(x, y); else tex.g.moveTo(x, y); }); tex.g.stroke();
    for (const p of T.pts) tex.g.fillRect(G.x0 + p.x * G.sc - 3, G.y0 + p.y * G.sc - 3, 6, 6);
    tex.g.lineWidth = 1;
  }

  const target = () => { const t = tex.target(); if (!t) tex.hist.drop(); return t; };
  function strokeNow() {
    if (T.pts.length < 2) { tex.status('Click at least two points first.', true); return; }
    tex.step('Path stroke'); const t = target(); if (!t) return;
    const r = strokePath(t.b, paintCtx(t), T.pts, { smooth: T.smooth, symmetry: T.sym });
    T.pts = []; changed(t.into, r); buildBox();
  }
  function fillNow() {
    if (T.pts.length < 3) { tex.status('Click at least three points first.', true); return; }
    tex.step('Polygon fill'); const t = target(); if (!t) return;
    const r = fillPolygon(tex.s, t.L, T.pts, t.into, t.vals, { sel: tex.ui.onlyIslands ? tex.sel : null });
    T.pts = []; changed(t.into, r); buildBox();
  }
  function smartNow(project: boolean) {
    const m = smartById(smartId)!;
    tex.step(`Smart material: ${m.name}`);
    if (!project) { const { skipped } = applySmart(tex.s, m, smartOpts, smartSize); tex.cur = tex.s.layers[tex.s.layers.length - 1].id; changed(tex.s.maps);
      tex.status(skipped.length ? `${m.name} added. Not in this set, so skipped: ${skipped.map((k) => mapInfo(k).name).join(', ')}.` : `${m.name} added as a material layer.`); tex.buildLayers(); return; }
    const L = tex.layer(); if (L.kind !== 'paint' || L.locked) { tex.hist.drop(); tex.status('Pick an unlocked paint layer to project onto.', true); return; }
    const area = T.pts.length >= 3 ? polygonCoverage(T.pts, tex.s.w, tex.s.h) : null;
    projectMaterial(tex.s, L, renderSmart(m, smartSize, smartOpts), { anchor: anchor(), xf, repeat, area, sel: tex.ui.onlyIslands ? tex.sel : null });
    L.material = true; T.pts = []; changed(tex.s.maps); tex.status(`${m.name} projected${area ? ' inside the polygon' : ''}.`);
  }
  function levelsNow(auto: boolean) {
    const L = tex.layer(), pl = lvMap === 'mask' ? L.mask : L.maps[lvMap];
    if (!pl) { tex.status('That layer has nothing in that map yet.', true); return; }
    if (auto) { const f = pl.toFloat(), c = pl.c, v: number[] = []; for (let i = 0; i < f.length; i += c) if (f[i + c - 1] > 0 || lvMap === 'mask') v.push(f[i]); lv = autoLevels(v); buildBox(); return; }
    tex.step('Levels'); levelsLayer(tex.s, L, lvMap, lv, tex.ui.onlyIslands ? tex.sel : null); lv = { ...LEVELS_NONE }; changed(lvMap === 'mask' ? tex.s.maps : [lvMap]); buildBox();
  }

  function buildBox() {
    const num = (label: string, min: number, max: number, step: number, get: () => number, put: (v: number) => void, help: string) => tex.slider({ label, min, max, step, get, put, help });
    const m = smartById(smartId)!;
    const mode = (id: MatMode, label: string, hint: string, title: string) => tex.key(label, T.mode === id, () => (T.mode === id ? setMode('none', 'Tool off.') : setMode(id, hint)), title);
    tex.fill(box,
      tex.el('div', { class: 'hint' }, 'Substance-style tools for the Materials view. Each one paints into every map the layer has.'),
      tex.row(tex.key('Smudge', false, () => { tex.brush = smudgeBrush(); tex.ui.tool = 'brush'; tex.buildTools(); tex.buildBrush(); tex.status('Smudge brush chosen. Drag on the picture.'); }, 'Drag pixels along in every map'),
        tex.key('Clone', false, () => { tex.brush = cloneBrush(); tex.ui.tool = 'brush'; tex.cloneOff = null; tex.buildTools(); tex.buildBrush(); tex.status('Clone brush chosen. Alt+click the copy-from spot, then paint.'); }, 'Copy from another spot'),
        mode('pick', 'Material picker', 'Click the picture: the brush takes every map at that spot.', 'Pick colour, roughness, metal and height together')),
      tex.row(mode('path', 'Path', 'Click points along the line, then press Stroke path.', 'Click points, smooth them, stroke with the brush'),
        mode('polygon', 'Polygon', 'Click the corners, then press Fill polygon.', 'Click corners, fill the shape'),
        mode('quickmask', 'Quick mask', 'Paint the red area. It becomes a selection or a layer mask.', 'Paint a temporary mask'),
        mode('anchor', 'Anchor', 'Click where scale and turn should pivot.', 'Set the pivot for projection')),
      ...(T.pts.length ? [tex.el('div', { class: 'small' }, `${T.pts.length} point${T.pts.length > 1 ? 's' : ''}`),
        tex.row(tex.key('Stroke path', false, strokeNow), tex.key('Fill polygon', false, fillNow), tex.key('Undo point', false, () => { T.pts.pop(); buildBox(); tex.draw(); }), tex.key('Clear points', false, () => { T.pts = []; buildBox(); tex.draw(); }))] : []),
      num('Path smoothing', 0, 1, 0.05, () => T.smooth, (v) => { T.smooth = v; }, '0 = straight corners, 1 = a smooth curve through your points'),
      tex.select('Symmetry', SYM_MODES, T.sym.mode, (v) => { T.sym = { ...T.sym, mode: v, cx: T.sym.cx || tex.s.w / 2, cy: T.sym.cy || tex.s.h / 2 }; buildBox(); }, 'Used by Stroke path. Mirror lines sit at the anchor point, or the middle.'),
      ...(T.sym.mode === 'radial' ? [num('Arms', 2, 32, 1, () => T.sym.arms, (v) => { T.sym.arms = v; }, 'How many copies turn round the centre')] : []),
      tex.row(tex.key('Symmetry at anchor', false, () => { const a = anchor(); T.sym.cx = a.x; T.sym.cy = a.y; tex.status('Symmetry centre moved to the anchor point.'); }, 'Put the mirror lines and the radial centre on the anchor')),
      ...(T.qm ? [tex.row(tex.key('Invert mask', false, () => { T.qm!.invert(); tex.draw(); }), tex.key('To selection', false, () => { tex.sel = T.qm!.toSelection(); tex.ui.onlyIslands = true; tex.selOverlay(); tex.status('Quick mask is now the selection (Only on chosen islands is on).'); }),
        tex.key('To layer mask', false, () => { tex.step('Mask from quick mask'); T.qm!.toLayerMask(tex.layer(), tex.s.bits); tex.dropComp(); tex.refreshAll(); }), tex.key('Clear', false, () => { T.qm = null; tex.draw(); buildBox(); }))] : []),
      tex.el('div', { class: 'small' }, `Smart material · ${m.about}`),
      tex.select('Material', SMART.map((x) => [x.id, x.name] as [string, string]), smartId, (v) => { smartId = v; smartOpts = smartDefaults(smartById(v)!); buildBox(); }),
      ...m.swatches.map(([label], i) => label === 'Unused' ? '' : tex.colourIn(label, hexRgb(smartOpts.colours[i]), (c) => { smartOpts.colours[i] = rgbHex(c); })),
      num('Scale', 0.5, 4, 0.5, () => smartOpts.scale, (v) => { smartOpts.scale = v; }, 'More means smaller bricks, boards and grains'),
      num('Wear', 0, 1, 0.05, () => smartOpts.wear, (v) => { smartOpts.wear = v; }, 'Chips, stains, rust and dirt'),
      num('Seed', 1, 99, 1, () => smartOpts.seed, (v) => { smartOpts.seed = v; }, 'Another random layout'),
      tex.select('Detail size', [[256, '256'], [512, '512'], [1024, '1024'], [2048, '2048']], smartSize, (v) => { smartSize = v; }, 'The material is made at this size and repeats. Bigger is sharper and slower.'),
      tex.row(tex.key('Add smart material', false, () => smartNow(false), 'A new material layer over the whole sheet', 'red'), tex.key('Project into layer', false, () => smartNow(true), 'Lay it on the open paint layer, inside the polygon if you clicked one')),
      num('Move X (px)', -tex.s.w, tex.s.w, 1, () => xf.dx, (v) => { xf.dx = v; }, 'Projection: slide the material'), num('Move Y (px)', -tex.s.h, tex.s.h, 1, () => xf.dy, (v) => { xf.dy = v; }, 'Projection: slide the material'),
      num('Projection scale', 0.1, 8, 0.1, () => xf.scale, (v) => { xf.scale = v; }, 'Projection: grow or shrink round the anchor'), num('Projection turn (deg)', -180, 180, 1, () => xf.turn, (v) => { xf.turn = v; }, 'Projection: turn round the anchor'),
      tex.tick('Repeat the material', repeat, (v) => { repeat = v; }, 'Off: one copy, nothing outside it'),
      tex.select('Levels on', [['mask', 'Layer mask'], ...tex.s.maps.map((k) => [k, MAPS.find((q) => q.id === k)!.name] as [string, string])], lvMap, (v) => { lvMap = v as MapId | 'mask'; }, 'Which map of the open layer'),
      num('Black point', 0, 1, 0.01, () => lv.inLo, (v) => { lv.inLo = v; }, 'Input darker than this becomes black'), num('White point', 0, 1, 0.01, () => lv.inHi, (v) => { lv.inHi = v; }, 'Input lighter than this becomes white'),
      num('Gamma', 0.2, 4, 0.05, () => lv.gamma, (v) => { lv.gamma = v; }, 'Above 1 brightens the middle'), num('Output black', 0, 1, 0.01, () => lv.outLo, (v) => { lv.outLo = v; }, 'Lowest result'), num('Output white', 0, 1, 0.01, () => lv.outHi, (v) => { lv.outHi = v; }, 'Highest result'),
      tex.row(tex.key('Auto levels', false, () => levelsNow(true), 'Set the points from what is painted'), tex.key('Apply levels', false, () => levelsNow(false), 'Change the pixels of the open layer', 'red')));
    return box;
  }
  buildBox();
}
