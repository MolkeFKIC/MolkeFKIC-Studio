// TEXTURE panel, painting
// Owns paint, fill, gradient, pick colour, island pick and the selection overlay.
import { MapId, Layer, MAPS, nv, planeOf, mapInfo } from '../set';
import { Brush, Stroke, TOOL_NAMES, PaintCtx } from '../brush';
import { SymmetricStroke } from '../tools/symmetry';
import { Plane } from '../plane';
import { lum, rgbHex } from '../composite';
import { Ctx } from './context';

export function paintingPanel(tex: Ctx) {
  Object.assign(tex, { target, beginStroke, flushStroke, endStroke, fillAt, writeRegion, gradientNow, pickAt, islandAt, makeSel, selOverlay });
  tex.values = (): Partial<Record<MapId, number[]>> => ({ color: tex.ui.fg.slice(), height: [tex.ui.height], rough: [tex.ui.rough], metal: [tex.ui.metal], ao: [tex.ui.ao], emit: tex.ui.emit.slice(), normal: [0.5, 0.5, 1] });

  tex.intoMaps = (): MapId[] => { const w = (tex.brush.into ?? tex.ui.into).filter((m) => tex.s.maps.includes(m)); return w.length ? w : [tex.s.maps[0]]; };

  /** The layer a stroke paints into: the layer itself, or a stand-in that paints its mask (white shows, black hides). */
  function target(): { L: Layer; into: MapId[]; vals: Partial<Record<MapId, number[]>>; b: Brush } | null {
    const L = tex.layer();
    if (L.locked) { tex.status('That layer is locked: click its padlock to paint on it.', true); return null; }
    if (tex.editMask) {
      if (!L.mask) L.mask = Plane.filled(tex.s.w, tex.s.h, 2, tex.s.bits, [1, 1]);
      const proxy: Layer = { ...L, maps: { height: L.mask }, mask: null };
      const erase = tex.brush.tool === 'erase', v = erase ? 0 : lum(tex.ui.fg[0], tex.ui.fg[1], tex.ui.fg[2]);
      return { L: proxy, into: ['height'], vals: { height: [v] }, b: erase ? { ...tex.brush, tool: 'paint', into: undefined, mat: undefined, rel: undefined } : { ...tex.brush, into: undefined, mat: undefined, rel: undefined } };
    }
    if (L.kind !== 'paint') { tex.status('Adjustment and fill layers have no paint: paint on their mask (Edit mask), or pick a paint layer.', true); return null; }
    return { L, into: tex.intoMaps(), vals: tex.values(), b: tex.brush };
  }

  tex.stroke = null;

  tex.snapComp = {};

  /** `mirror` off keeps the Materials symmetry out of a stroke (painting on the 3D model projects, so it stays one stroke). */
  function beginStroke(x: number, y: number, p: number, first = true, mirror = true): Stroke | SymmetricStroke | null {
    const t = tex.target(); if (!t) return null;
    tex.step(tex.editMask ? 'Painted the mask' : `${TOOL_NAMES[t.b.tool]}: ${tex.brush.name}`);
    tex.snapComp = {};
    if ((t.b.tool === 'clone' || t.b.tool === 'heal') && !tex.cloneSrc) { tex.hist.drop(); tex.status('Alt+click where to copy from first (on the flat texture).', true); return null; }
    if (tex.cloneSrc && (t.b.tool === 'clone' || t.b.tool === 'heal')) tex.cloneOff ??= { dx: x - tex.cloneSrc.x, dy: y - tex.cloneSrc.y };
    const ctx: PaintCtx = {
      set: tex.s, layer: t.L, into: t.into, values: t.vals, back: tex.ui.bg.slice(), sel: tex.ui.onlyIslands ? tex.sel : null,
      wrapX: tex.wrapX(), wrapY: tex.wrapY(), mirrorX: tex.ui.mirrorX, mirrorY: tex.ui.mirrorY,
      cloneFrom: tex.cloneOff ? { dx: Math.round(tex.cloneOff.dx), dy: Math.round(tex.cloneOff.dy), all: true } : undefined,
      sample: (m) => tex.snapComp[m] ??= tex.compOf(m).slice(),
      pattern: tex.patternPic ?? undefined,
    };
    const sym = mirror ? tex.matTools?.sym : undefined;
    const st = sym && sym.mode !== 'off' ? new SymmetricStroke(t.b, ctx, sym) : new Stroke(t.b, ctx);
    tex.stroke = { st, maps: tex.editMask ? MAPS.map((m) => m.id).filter((m) => tex.s.maps.includes(m)) : st.maps, mask: tex.editMask };
    if (first) { st.to(x, y, p); tex.flushStroke(); }
    tex.painting = true; return st;
  }

  function flushStroke() {
    if (!tex.stroke) return;
    const st = tex.stroke.st;
    let d;
    if (st instanceof SymmetricStroke) d = st.takeDirty(); else { d = st.dirty; st.dirty = null; }
    if (d) { tex.layer().ver = nv(); tex.changed(tex.stroke.maps, d); }
  }

  function endStroke() { tex.stroke = null; tex.painting = false; tex.snapComp = {}; tex.refreshLayers(); }

  tex.patternPic = null;

  // flood fill by colour, by island, or the whole layer
  function fillAt(px: number, py: number) {
    const t = tex.target(); if (!t) return;
    const W = tex.s.w, H = tex.s.h, n = W * H, region = new Uint8Array(n);
    const x0 = Math.floor(px), y0 = Math.floor(py); if (x0 < 0 || y0 < 0 || x0 >= W || y0 >= H) return;
    if (tex.ui.fillMode === 'island') {
      if (!tex.islands) { tex.status('Load your model first (Texture set box): then Fill finds its UV islands.', true); return; }
      const id = tex.islands[y0 * W + x0]; if (id < 0) { tex.status('No island there: click inside one of the UV shapes.', true); return; }
      for (let i = 0; i < n; i++) if (tex.islands[i] === id) region[i] = 1;
    } else if (tex.ui.fillMode === 'layer') region.fill(1);
    else {
      const src = tex.ui.shown === 'nrm' || tex.ui.shown === 'lit' ? tex.compOf('color') : tex.compOf(tex.ui.shown), i0 = (y0 * W + x0) * 4, tol = tex.ui.tolerance;
      const like = (i: number) => Math.abs(src[i * 4] - src[i0]) <= tol && Math.abs(src[i * 4 + 1] - src[i0 + 1]) <= tol && Math.abs(src[i * 4 + 2] - src[i0 + 2]) <= tol && Math.abs(src[i * 4 + 3] - src[i0 + 3]) <= tol;
      if (!tex.ui.contiguous) { for (let i = 0; i < n; i++) if (like(i)) region[i] = 1; }
      else {
        const q = new Int32Array(n); let h = 0, e = 0; q[e++] = y0 * W + x0; region[y0 * W + x0] = 1;
        while (h < e) { const i = q[h++], x = i % W, y = (i / W) | 0;
          const nb = [x > 0 ? i - 1 : tex.wrapX() ? i + W - 1 : -1, x < W - 1 ? i + 1 : tex.wrapX() ? i - W + 1 : -1, y > 0 ? i - W : tex.wrapY() ? i + (H - 1) * W : -1, y < H - 1 ? i + W : tex.wrapY() ? i - (H - 1) * W : -1];
          for (const j of nb) if (j >= 0 && !region[j] && like(j)) { region[j] = 1; q[e++] = j; } }
      }
    }
    if (tex.sel && tex.ui.onlyIslands) for (let i = 0; i < n; i++) region[i] &= tex.sel[i];
    tex.step(tex.ui.fillMode === 'island' ? 'Filled an island' : tex.ui.fillMode === 'layer' ? 'Filled the layer' : 'Filled');
    tex.writeRegion(t, (i) => region[i] ? 1 : 0, () => t.vals);
  }

  /** Lay values over the target layer by a 0..1 amount per pixel (normal blend, brush opacity). */
  function writeRegion(t: NonNullable<ReturnType<typeof tex.target>>, amt: (i: number, x: number, y: number) => number, val: (x: number, y: number) => Partial<Record<MapId, number[]>>) {
    const W = tex.s.w, op = tex.brush.opacity;
    for (const m of t.into) {
      const P = planeOf(tex.s, t.L, m), c = P.c, f = P.toFloat();
      for (let y = 0; y < tex.s.h; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x, a = amt(i, x, y) * op; if (a <= 0) continue;
        const v = val(x, y)[m] ?? mapInfo(m).base, j = i * c;
        const va = c === 2 ? (v[1] ?? 1) : (v[3] ?? 1), oa = f[j + c - 1], sa = a * va, na = sa + oa * (1 - sa);
        if (na <= 0) { for (let k = 0; k < c; k++) f[j + k] = 0; continue; }
        for (let k = 0; k < c - 1; k++) f[j + k] = (v[k] * sa + f[j + k] * oa * (1 - sa)) / na;
        f[j + c - 1] = na;
      }
      P.fromFloat(f);
    }
    tex.layer().ver = nv();
    tex.changed(tex.editMask ? tex.s.maps : t.into);
  }

  tex.gradDrag = null;

  function gradientNow() {
    const t = tex.target(); if (!t || !tex.gradDrag) return;
    const { a, b } = tex.gradDrag, dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
    tex.step('Gradient');
    const v0 = t.vals, v1: Partial<Record<MapId, number[]>> = {};
    for (const m of t.into) { const c = mapInfo(m).c; v1[m] = tex.ui.gradTo === 'clear' ? [...(v0[m] ?? [0]).slice(0, c - 1), 0] : m === 'color' || m === 'emit' ? [...tex.ui.bg, 1] : tex.editMask ? [1 - (v0[m]?.[0] ?? 0), 1] : [1 - (v0[m]?.[0] ?? 0), 1]; }
    const tAt = (x: number, y: number) => Math.min(1, Math.max(0, ((x + 0.5 - a.x) * dx + (y + 0.5 - a.y) * dy) / L2));
    const mix = (x: number, y: number) => { const k = tAt(x, y), o: Partial<Record<MapId, number[]>> = {};
      for (const m of t.into) { const p = [...(v0[m] ?? [0]).slice(0, mapInfo(m).c - 1), 1], q = v1[m]!; o[m] = p.map((v, i) => v + ((q[i] ?? 1) - v) * k); }
      return o; };
    tex.writeRegion(t, (i) => tex.sel && tex.ui.onlyIslands ? tex.sel[i] : 1, mix);
  }

  function pickAt(x: number, y: number) {
    const xi = Math.floor(x), yi = Math.floor(y); if (xi < 0 || yi < 0 || xi >= tex.s.w || yi >= tex.s.h) return;
    const sh: MapId = tex.ui.shown === 'nrm' || tex.ui.shown === 'lit' ? 'color' : tex.ui.shown, c = tex.compOf(sh), i = (yi * tex.s.w + xi) * 4;
    if (sh === 'color') tex.ui.fg = [c[i], c[i + 1], c[i + 2]];
    else if (sh === 'emit') tex.ui.emit = [c[i], c[i + 1], c[i + 2]];
    else if (sh === 'height' || sh === 'rough' || sh === 'metal' || sh === 'ao') tex.ui[sh] = c[i];
    tex.status(`Picked ${mapInfo(sh).name.toLowerCase()} ${sh === 'color' || sh === 'emit' ? rgbHex([c[i], c[i + 1], c[i + 2]]) : Math.round(c[i] * 100) + ' %'}.`);
    tex.saveUi(); tex.buildColour();
  }

  function islandAt(x: number, y: number, add: boolean) {
    if (!tex.islands) { tex.status('Load your model first: then click its UV islands to paint only inside them.', true); return; }
    const xi = Math.floor(x), yi = Math.floor(y); if (xi < 0 || yi < 0 || xi >= tex.s.w || yi >= tex.s.h) return;
    const id = tex.islands[yi * tex.s.w + xi];
    if (id < 0) { if (!add) tex.chosen.clear(); }
    else if (add || tex.chosen.has(id)) { if (tex.chosen.has(id)) tex.chosen.delete(id); else tex.chosen.add(id); }
    else { tex.chosen.clear(); tex.chosen.add(id); }
    tex.makeSel(); tex.status(tex.chosen.size ? `${tex.chosen.size} island${tex.chosen.size > 1 ? 's' : ''} chosen: brushes, fills and effects stay inside. Click empty space to clear.` : 'No islands chosen: paint goes everywhere.');
  }

  function makeSel() {
    tex.sel = null;
    if (tex.islands && tex.chosen.size) { tex.sel = new Uint8Array(tex.s.w * tex.s.h); for (let i = 0; i < tex.sel.length; i++) if (tex.chosen.has(tex.islands[i])) tex.sel[i] = 1; }
    tex.selOverlay(); tex.draw();
  }

  // a pink tint over chosen islands
  tex.selImg = null;

  function selOverlay() {
    if (!tex.sel) { tex.selImg = null; return; }
    tex.selImg = document.createElement('canvas'); tex.selImg.width = tex.s.w; tex.selImg.height = tex.s.h;
    const q = tex.selImg.getContext('2d')!, d = q.createImageData(tex.s.w, tex.s.h);
    for (let i = 0; i < tex.sel.length; i++) if (!tex.sel[i]) { d.data[i * 4 + 3] = 90; }
    q.putImageData(d, 0, 0);
  }
}
