// TEXTURE panel, place
// Owns placing a pasted or imported picture, paste from the clipboard, and the Place box.
import { Shape, setCorners, handles, startDrag, inside, Tool as TTool, corners } from '../../ui/transform';
import { drawWarped } from '../warp';
import { Layer, planeOf, newLayer, nv } from '../set';
import { Ctx } from './context';

export function placePanel(tex: Ctx) {
  Object.assign(tex, { startFloating, placeDown, commitFloating, pictureFromBlob, buildPlace });
  function startFloating(src: CanvasImageSource & { width: number; height: number }, name: string) {
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d')!.drawImage(src, 0, 0);
    const k = Math.min(1, tex.s.w / c.width, tex.s.h / c.height), w = c.width * k, h = c.height * k, x = (tex.s.w - w) / 2, y = (tex.s.h - h) / 2;
    const S: Shape = { pts: [], warped: false, crop: { l: 0, t: 0, r: 1, b: 1 } };
    setCorners(S, [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]);
    tex.floating = { img: c, S, drag: null, name }; tex.ui.tool = 'place';
    tex.status(`${name}: drag to move, corners to size (Shift keeps the shape), the pink handle turns. Pick Skew, Perspective or Warp in the Place box. Enter puts it down as a new layer, Esc cancels.`);
    tex.buildTools(); tex.buildPlace(); tex.draw();
  }

  function placeDown(p: { x: number; y: number }, e: PointerEvent) {
    const F = tex.floating!, G = tex.geom(), rad = 9 / G.sc;
    const h = handles(F.S, tex.ui.placeTool, 1, 24 / G.sc).find((q) => Math.hypot(q.at.x - p.x, q.at.y - p.y) < rad);
    if (h) F.drag = startDrag(F.S, h.kind, h.i, p);
    else if (inside(F.S, p)) F.drag = startDrag(F.S, 'move', 0, p);
    else if (e.detail === 2) tex.commitFloating();
  }

  function commitFloating(into: 'new' | 'current' = 'new') {
    if (!tex.floating) return;
    const c = document.createElement('canvas'); c.width = tex.s.w; c.height = tex.s.h; const q = c.getContext('2d')!;
    q.imageSmoothingEnabled = true; q.imageSmoothingQuality = 'high';
    const reps = tex.wrapX() || tex.wrapY() ? [-1, 0, 1] : [0];
    for (const oy of tex.wrapY() ? reps : [0]) for (const ox of tex.wrapX() ? reps : [0]) drawWarped(q, tex.floating.img, tex.floating.S, (p) => ({ x: p.x + ox * tex.s.w, y: p.y + oy * tex.s.h }));
    const d = q.getImageData(0, 0, tex.s.w, tex.s.h).data, f = new Float32Array(tex.s.w * tex.s.h * 4);
    for (let i = 0; i < d.length; i++) f[i] = d[i] / 255;
    if (tex.sel && tex.ui.onlyIslands) for (let i = 0; i < tex.sel.length; i++) if (!tex.sel[i]) f[i * 4 + 3] = 0;
    tex.step(`Placed ${tex.floating.name}`);
    let L: Layer;
    if (into === 'current' && tex.layer().kind === 'paint' && !tex.layer().locked) {
      L = tex.layer(); const P = planeOf(tex.s, L, 'color'), o = P.toFloat();
      for (let i = 0; i < tex.s.w * tex.s.h; i++) { const j = i * 4, sa = f[j + 3], oa = o[j + 3], na = sa + oa * (1 - sa); if (na <= 0) continue;
        for (let k = 0; k < 3; k++) o[j + k] = (f[j + k] * sa + o[j + k] * oa * (1 - sa)) / na; o[j + 3] = na; }
      P.fromFloat(o);
    } else {
      L = newLayer(tex.s, tex.floating.name); const P = planeOf(tex.s, L, 'color'); P.fromFloat(f);
      const i = tex.s.layers.findIndex((x) => x.id === tex.cur); tex.s.layers.splice(i + 1, 0, L); tex.cur = L.id;
    }
    L.ver = nv(); tex.floating = null; tex.ui.tool = 'brush';
    tex.changed(['color']); tex.refreshAll();
  }

  async function pictureFromBlob(b: Blob, name: string) {
    try { const bm = await createImageBitmap(b); tex.startFloating(bm, name); } catch { tex.status('Could not read that picture.', true); }
  }

  document.addEventListener('paste', (e) => {
    if (tex.root.hidden) return;
    const t = e.target as HTMLElement | null; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const it = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith('image/'));
    if (!it) { tex.status('The clipboard has no picture in it. Copy one (Photoshop, a browser, Snipping Tool) and press Ctrl+V again.', true); return; }
    e.preventDefault(); const f = it.getAsFile(); if (f) void tex.pictureFromBlob(f, 'Pasted picture');
  });

  // ---------- place box ----------
  function buildPlace() {
    tex.placeBox.hidden = !tex.floating;
    if (!tex.floating) return;
    const T: [TTool, string, string][] = [['move', 'Move / size', 'Drag inside to move, corners and edges to size, pink handle to turn'], ['rotate', 'Turn', 'Drag a corner to turn'], ['skew', 'Skew', 'Drag an edge to slant'], ['persp', 'Perspective', 'Drag a corner on its own'], ['warp', 'Warp', 'Bend it with 16 points']];
    tex.fill(tex.placeBox, tex.el('div', { class: 'row wrap' }, ...T.map(([t, n, h]) => tex.key(n, tex.ui.placeTool === t, () => { tex.ui.placeTool = t; tex.buildPlace(); tex.draw(); }, h))),
      tex.row(tex.key('Fill the sheet', false, () => { setCorners(tex.floating!.S, [{ x: 0, y: 0 }, { x: tex.s.w, y: 0 }, { x: tex.s.w, y: tex.s.h }, { x: 0, y: tex.s.h }]); tex.draw(); }, 'Stretch it over the whole texture'),
        tex.key('Flip ↔', false, () => { const c = corners(tex.floating!.S); setCorners(tex.floating!.S, [c[1], c[0], c[3], c[2]]); tex.draw(); }), tex.key('Flip ↕', false, () => { const c = corners(tex.floating!.S); setCorners(tex.floating!.S, [c[3], c[2], c[1], c[0]]); tex.draw(); })),
      tex.row(tex.key('Place as new layer', false, () => tex.commitFloating('new'), 'Enter', 'red'), tex.key('Place on this layer', false, () => tex.commitFloating('current')), tex.key('Cancel', false, () => { tex.floating = null; tex.ui.tool = 'brush'; tex.buildPlace(); tex.buildTools(); tex.draw(); }, 'Esc')),
      tex.key('Use as pattern stamp', false, () => { const c = tex.floating!.img, d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, f = new Float32Array(d.length); for (let i = 0; i < d.length; i++) f[i] = d[i] / 255; tex.patternPic = { w: c.width, h: c.height, rgba: f }; tex.floating = null; tex.ui.tool = 'brush'; tex.chooseBrush('clone-and-heal/pattern-stamp'); tex.buildPlace(); tex.status('Pattern stamp now paints that picture (it repeats).'); }, 'Paint this picture with the Pattern stamp brush instead of placing it'));
  }
}
