// TEXTURE panel, viewport
// Owns the picture area: the canvases, zoom and pan, drawing, the pointer, the wheel and the keys.
import { tabStatus } from '../../log';
import { drawWarped } from '../warp';
import { corners, handles, dragTo } from '../../ui/transform';
import { findTemplate } from '../templates';
import { tileOffsets } from '../model';
import { Ctx, Tool } from './context';

export function viewportPanel(tex: Ctx) {
  Object.assign(tex, { status, draw, drawNow, drawGuides });
  tex.canvas = tex.el('canvas', { width: 800, height: 600, tabIndex: 0, 'aria-label': 'Texture: paint with the mouse or pen' }) as HTMLCanvasElement;

  tex.g = tex.canvas.getContext('2d')!;

  tex.canvas3 = tex.el('canvas', { 'aria-label': 'Light box: your model wearing the texture. Paint on it with the brush; right-drag turns it, middle-drag moves, wheel zooms, Shift+drag moves the light' }) as HTMLCanvasElement;

  tex.monitor = tex.el('div', { class: 'monitor tex-monitor' }, tex.canvas, tex.canvas3);

  tex.lb = null;

  tex.statusEl = tex.el('div', { class: 'panel-display' }, 'READY');

  tex.hint = tex.el('div', { class: 'hint' }, 'Left button paints. Alt+click picks a colour (with Clone or Heal: sets where to copy from). Wheel zooms, Space or middle button + drag moves. [ ] brush size, Shift+[ ] hardness. B brush, E eraser, G fill, P pick, I islands, X swap colours, F fit, T tile preview, W wireframe, Ctrl+V paste a picture, Enter places it, Esc cancels. Ctrl+Z undo, Ctrl+Y redo.');

  tex.mapBar = tex.el('div', { class: 'tex-mapbar' });

  // Tile preview and wireframe: two buttons over the picture. They flip the same settings as the View and Model boxes
  // (ui.tiled, ui.uvWires), so a change from any of them shows in all; syncBar() keeps the buttons in step on every draw.
  const flip = (name: 'tiled' | 'uvWires', msg: (on: boolean) => string) => () => {
    tex.ui[name] = !tex.ui[name]; tex.saveUi(); tex.buildView(); tex.buildModel(); tex.draw(); tex.status(msg(tex.ui[name]));
  };
  const tileBtn = tex.key('Tile preview (T)', false, flip('tiled', (on) => on ? 'Tile preview on: the picture repeats all round.' : 'Tile preview off.'), 'Repeat the picture to check the seams. A set that tiles sideways (a trim sheet) repeats 5 across; one that tiles up and down repeats 5 high; the rest repeat 3 by 3.', 'small');
  const wireBtn = tex.key('Wireframe (W)', false, flip('uvWires', (on) => (on ? 'Wireframe on: every edge of the model\'s UV layout.' : 'Wireframe off.') + (!tex.model && !tex.uvImg ? ' Nothing to draw yet: load a model in the Model box.' : '')), 'Draw the model\'s UV wires over the picture', 'small');
  const viewBar = tex.el('div', { class: 'tex-mapbar' }, tileBtn, wireBtn);
  let shown = '';
  const syncBar = () => { const now = `${tex.ui.tiled}${tex.ui.uvWires}`; if (now === shown) return; shown = now; tileBtn.classList.toggle('on', tex.ui.tiled); wireBtn.classList.toggle('on', tex.ui.uvWires); };

  tex.side = tex.el('main', { class: 'monitor-side', 'data-title': 'Texture' }, tex.mapBar, viewBar, tex.monitor, tex.statusEl, tex.hint);

  tex.consoleEl = tex.el('aside', { class: 'console', 'data-title': 'Texture' });

  tex.root.append(tex.side, tex.consoleEl);

  function status(m: string, warn = false) { tabStatus(tex.statusEl, 'TEXTURE', m, warn); }

  tex.view = { zoom: 1, panX: 0, panY: 0 };

  tex.ro = new ResizeObserver(() => { const r = tex.canvas.getBoundingClientRect(), d = devicePixelRatio || 1; const w = Math.max(64, Math.round(r.width * d)), h = Math.max(64, Math.round(r.height * d)); if (w !== tex.canvas.width || h !== tex.canvas.height) { tex.canvas.width = w; tex.canvas.height = h; tex.draw(); } });

  tex.ro.observe(tex.canvas);

  tex.geom = () => {
    const { ox, oy } = tileOffsets(tex.s.tile, tex.ui.tiled), fit = Math.min(tex.canvas.width / (tex.s.w * ox.length), tex.canvas.height / (tex.s.h * oy.length)) * 0.94, sc = fit * tex.view.zoom;
    return { sc, x0: (tex.canvas.width - tex.s.w * sc) / 2 + tex.view.panX, y0: (tex.canvas.height - tex.s.h * sc) / 2 + tex.view.panY };
  };

  tex.toTex = (e: { clientX: number; clientY: number }) => {
    const r = tex.canvas.getBoundingClientRect(), d = tex.canvas.width / r.width, G = tex.geom();
    return { x: ((e.clientX - r.left) * d - G.x0) / G.sc, y: ((e.clientY - r.top) * d - G.y0) / G.sc };
  };

  tex.wrapX = () => tex.s.tile === 'both' || tex.s.tile === 'x';
  tex.wrapY = () => tex.s.tile === 'both' || tex.s.tile === 'y';

  // checker behind see-through parts
  tex.checker = (() => { const c = document.createElement('canvas'); c.width = c.height = 16; const q = c.getContext('2d')!; q.fillStyle = '#5a5a5a'; q.fillRect(0, 0, 16, 16); q.fillStyle = '#7a7a7a'; q.fillRect(0, 0, 8, 8); q.fillRect(8, 8, 8, 8); return c; })();

  tex.hover = null;
  tex.raf = 0;

  function draw() { if (!tex.raf) tex.raf = requestAnimationFrame(() => { tex.raf = 0; tex.drawNow(); }); }

  function drawNow() {
    const G = tex.geom(), W = tex.s.w * G.sc, H = tex.s.h * G.sc;
    tex.g.setTransform(1, 0, 0, 1, 0, 0);
    tex.g.fillStyle = getComputedStyle(tex.root).getPropertyValue('--desk') || '#202020'; tex.g.fillRect(0, 0, tex.canvas.width, tex.canvas.height);
    if (!tex.imgData) tex.paintImg();
    const { ox: repX, oy: repY } = tileOffsets(tex.s.tile, tex.ui.tiled);
    syncBar();
    tex.g.imageSmoothingEnabled = G.sc < 1;
    for (const oy of repY) for (const ox of repX) {
      const x = G.x0 + ox * W, y = G.y0 + oy * H;
      tex.g.save(); tex.g.fillStyle = tex.g.createPattern(tex.checker, 'repeat')!; tex.g.fillRect(x, y, W, H); tex.g.restore();
      tex.g.drawImage(tex.img, x, y, W, H);
      if (ox || oy) { tex.g.fillStyle = 'rgba(0,0,0,0.18)'; tex.g.fillRect(x, y, W, H); }
    }
    // UV layout picture and wires
    if (tex.uvImg && tex.ui.uvWires) { tex.g.globalAlpha = tex.ui.uvOpacity; tex.g.drawImage(tex.uvImg, G.x0, G.y0, W, H); tex.g.globalAlpha = 1; }
    if (tex.model && tex.ui.uvWires) {
      tex.g.strokeStyle = `rgba(0,255,17,${tex.ui.uvOpacity})`; tex.g.lineWidth = 1; tex.g.beginPath();
      const sg = tex.model.segs;
      for (let i = 0; i < sg.length; i += 4) {
        const ox = Math.floor(Math.min(sg[i], sg[i + 2])), oy = Math.floor(Math.min(sg[i + 1], sg[i + 3]));
        tex.g.moveTo(G.x0 + (sg[i] - ox) * W, G.y0 + (1 - (sg[i + 1] - oy)) * H); tex.g.lineTo(G.x0 + (sg[i + 2] - ox) * W, G.y0 + (1 - (sg[i + 3] - oy)) * H);
      }
      tex.g.stroke();
    }
    // chosen islands
    if (tex.sel && tex.chosen.size) { tex.g.strokeStyle = '#E406A2'; tex.g.setLineDash([4, 3]); tex.g.strokeRect(G.x0 + 0.5, G.y0 + 0.5, W - 1, H - 1); tex.g.setLineDash([]); }
    // guides from the template
    tex.drawGuides(G);
    tex.matTools?.draw(G);
    tex.g.strokeStyle = '#000'; tex.g.lineWidth = 1; tex.g.strokeRect(G.x0 - 0.5, G.y0 - 0.5, W + 1, H + 1);
    // floating picture
    if (tex.floating) {
      const to = (p: { x: number; y: number }) => ({ x: G.x0 + p.x * G.sc, y: G.y0 + p.y * G.sc });
      tex.g.imageSmoothingEnabled = true; tex.g.globalAlpha = 0.92; drawWarped(tex.g, tex.floating.img, tex.floating.S, to); tex.g.globalAlpha = 1;
      const c = corners(tex.floating.S).map(to);
      tex.g.strokeStyle = '#00FF11'; tex.g.setLineDash([5, 4]); tex.g.beginPath(); tex.g.moveTo(c[0].x, c[0].y); for (const p of c.slice(1)) tex.g.lineTo(p.x, p.y); tex.g.closePath(); tex.g.stroke(); tex.g.setLineDash([]);
      for (const h of handles(tex.floating.S, tex.ui.placeTool, 1, 24 / G.sc)) { const p = to(h.at); tex.g.fillStyle = h.kind === 'rot' ? '#E406A2' : '#fff'; tex.g.strokeStyle = '#000'; tex.g.beginPath(); tex.g.rect(p.x - 5, p.y - 5, 10, 10); tex.g.fill(); tex.g.stroke(); }
    }
    // clone source
    if (tex.cloneSrc && (tex.brush.tool === 'clone' || tex.brush.tool === 'heal')) { const x = G.x0 + tex.cloneSrc.x * G.sc, y = G.y0 + tex.cloneSrc.y * G.sc; tex.g.strokeStyle = '#E406A2'; tex.g.beginPath(); tex.g.moveTo(x - 8, y); tex.g.lineTo(x + 8, y); tex.g.moveTo(x, y - 8); tex.g.lineTo(x, y + 8); tex.g.stroke(); }
    // gradient drag
    if (tex.gradDrag) { tex.g.strokeStyle = '#fff'; tex.g.beginPath(); tex.g.moveTo(G.x0 + tex.gradDrag.a.x * G.sc, G.y0 + tex.gradDrag.a.y * G.sc); tex.g.lineTo(G.x0 + tex.gradDrag.b.x * G.sc, G.y0 + tex.gradDrag.b.y * G.sc); tex.g.stroke(); }
    // brush outline
    if (tex.hover && tex.ui.tool === 'brush' && !tex.floating) {
      const r = Math.max(1, tex.brush.size * G.sc / 2);
      tex.g.strokeStyle = 'rgba(255,255,255,0.9)'; tex.g.beginPath(); tex.g.ellipse(G.x0 + tex.hover.x * G.sc, G.y0 + tex.hover.y * G.sc, r, r * tex.brush.round, tex.brush.angle * Math.PI / 180, 0, Math.PI * 2); tex.g.stroke();
      tex.g.strokeStyle = 'rgba(0,0,0,0.6)'; tex.g.beginPath(); tex.g.ellipse(G.x0 + tex.hover.x * G.sc, G.y0 + tex.hover.y * G.sc, r + 1, r * tex.brush.round + 1, tex.brush.angle * Math.PI / 180, 0, Math.PI * 2); tex.g.stroke();
    }
  }

  function drawGuides(G: { sc: number; x0: number; y0: number }) {
    if (tex.s.trims?.length) { tex.g.strokeStyle = 'rgba(0,255,17,0.8)'; tex.g.fillStyle = 'rgba(0,255,17,0.9)'; tex.g.font = `${Math.max(10, Math.round(11 * (devicePixelRatio || 1)))}px sans-serif`; tex.g.beginPath();
      for (const st of tex.s.trims) { const y = G.y0 + st.y0 * G.sc; tex.g.moveTo(G.x0, y); tex.g.lineTo(G.x0 + tex.s.w * G.sc, y); tex.g.fillText(st.name, G.x0 + 4, y + 13); } tex.g.stroke(); }
    if (tex.s.atlas?.length) { tex.g.strokeStyle = 'rgba(228,6,162,0.9)'; tex.g.fillStyle = 'rgba(228,6,162,0.95)'; for (const a of tex.s.atlas) { tex.g.strokeRect(G.x0 + a.x * G.sc, G.y0 + a.y * G.sc, a.w * G.sc, a.h * G.sc); tex.g.fillText(a.name, G.x0 + a.x * G.sc + 3, G.y0 + a.y * G.sc + 12); } }
    const t = findTemplate(tex.s.template), gd = t?.guide; if (!gd || gd === 'trim') return;
    const W = tex.s.w * G.sc, H = tex.s.h * G.sc, n = gd === 'grid2' || gd === 'atlas2' ? 2 : gd === 'grid4' || gd === 'atlas4' || gd === 'decal' ? 4 : 0;
    tex.g.strokeStyle = 'rgba(228,6,162,0.7)'; tex.g.setLineDash([6, 4]); tex.g.beginPath();
    if (n) for (let k = 1; k < n; k++) { tex.g.moveTo(G.x0 + W * k / n, G.y0); tex.g.lineTo(G.x0 + W * k / n, G.y0 + H); tex.g.moveTo(G.x0, G.y0 + H * k / n); tex.g.lineTo(G.x0 + W, G.y0 + H * k / n); }
    tex.g.stroke(); tex.g.beginPath();
    tex.g.stroke(); tex.g.setLineDash([]);
  }

  // ---------- pointer ----------
  tex.panning = null;
  tex.space = false;
  tex.painting = false;
  tex.holdTimer = 0;

  tex.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  tex.canvas.addEventListener('pointerdown', (e) => {
    tex.canvas.focus(); tex.canvas.setPointerCapture(e.pointerId);
    if (e.button === 1 || tex.space) { tex.panning = { x: e.clientX, y: e.clientY, px: tex.view.panX, py: tex.view.panY }; return; }
    if (e.button !== 0) return;
    const p = tex.toTex(e), pr = e.pointerType === 'pen' ? e.pressure : 1;
    if (tex.floating) { tex.placeDown(p, e); return; }
    if (tex.pickMetal) { tex.metalFrom(p.x, p.y); return; }
    if (tex.matTools && tex.matTools.mode !== 'none' && tex.matTools.down(p.x, p.y)) return;
    if (e.altKey) { if (tex.brush.tool === 'clone' || tex.brush.tool === 'heal') { tex.cloneSrc = { x: p.x, y: p.y }; tex.cloneOff = null; tex.status('Copy-from point set. Now paint: the source follows your brush.'); tex.draw(); } else tex.pickAt(p.x, p.y); return; }
    const W = tex.s.w, H = tex.s.h; const wx = tex.wrapX() ? ((p.x % W) + W) % W : p.x, wy = tex.wrapY() ? ((p.y % H) + H) % H : p.y;
    switch (tex.ui.tool) {
      case 'brush': tex.painting = !!tex.beginStroke(wx, wy, pr); if (tex.painting && tex.brush.build) tex.holdTimer = window.setInterval(() => { tex.stroke?.st.hold(); tex.flushStroke(); }, 50); break;
      case 'fill': tex.fillAt(wx, wy); break;
      case 'pick': tex.pickAt(wx, wy); break;
      case 'island': tex.islandAt(wx, wy, e.shiftKey || e.ctrlKey); break;
      case 'gradient': tex.gradDrag = { a: p, b: p }; break;
      case 'place': tex.status('Paste a picture (Ctrl+V) or use Import picture first.', true); break;
    }
  });

  tex.canvas.addEventListener('pointermove', (e) => {
    if (tex.panning) { const d = tex.canvas.width / tex.canvas.getBoundingClientRect().width; tex.view.panX = tex.panning.px + (e.clientX - tex.panning.x) * d; tex.view.panY = tex.panning.py + (e.clientY - tex.panning.y) * d; tex.draw(); return; }
    const p = tex.toTex(e); tex.hover = p;
    if (tex.floating?.drag) { dragTo(tex.floating.S, tex.floating.drag, p, { shift: e.shiftKey, lock: e.shiftKey }); tex.draw(); return; }
    if (tex.gradDrag) { tex.gradDrag.b = p; tex.draw(); return; }
    if (tex.matTools?.mode === 'quickmask' && (e.buttons & 1) && tex.matTools.move(p.x, p.y)) return;
    if (tex.painting && tex.stroke) {
      const evs = (e as PointerEvent).getCoalescedEvents?.() ?? [e];
      for (const ev of evs) { const q = tex.toTex(ev); tex.stroke.st.to(q.x, q.y, ev.pointerType === 'pen' ? ev.pressure : 1); }
      tex.flushStroke(); return;
    }
    tex.draw();
  });

  tex.up = () => {
    tex.panning = null; clearInterval(tex.holdTimer); tex.matTools?.up();
    if (tex.floating?.drag) { tex.floating.drag = null; }
    if (tex.gradDrag) { if (Math.hypot(tex.gradDrag.b.x - tex.gradDrag.a.x, tex.gradDrag.b.y - tex.gradDrag.a.y) > 1) tex.gradientNow(); tex.gradDrag = null; tex.draw(); }
    if (tex.painting && tex.stroke) tex.endStroke();
  };

  tex.canvas.addEventListener('pointerup', tex.up);
 tex.canvas.addEventListener('pointercancel', tex.up);

  tex.canvas.addEventListener('pointerleave', () => { tex.hover = null; tex.draw(); });

  tex.canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = tex.canvas.getBoundingClientRect(), d = tex.canvas.width / r.width, mx = (e.clientX - r.left) * d, my = (e.clientY - r.top) * d;
    const G = tex.geom(), tx = (mx - G.x0) / G.sc, ty = (my - G.y0) / G.sc;
    tex.view.zoom = Math.min(64, Math.max(0.1, tex.view.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const G2 = tex.geom(); tex.view.panX += mx - (G2.x0 + tx * G2.sc); tex.view.panY += my - (G2.y0 + ty * G2.sc); tex.draw();
  }, { passive: false });

  // ---------- keys ----------
  window.addEventListener('keydown', (e) => {
    if (tex.root.hidden) return;
    const t = e.target as HTMLElement | null; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    if (k === ' ') { tex.space = true; e.preventDefault(); return; }
    if (ctrl && k === 'z') { e.preventDefault(); if (e.shiftKey) tex.hist.forward(); else tex.hist.back(); return; }
    if (ctrl && k === 'y') { e.preventDefault(); tex.hist.forward(); return; }
    if (ctrl) return;
    if (tex.floating && k === 'enter') { tex.commitFloating(); return; }
    if (tex.floating && k === 'escape') { tex.floating = null; tex.ui.tool = 'brush'; tex.buildTools(); tex.buildPlace(); tex.draw(); tex.status('Placing cancelled.'); return; }
    if (k === '[' || k === ']') { const up2 = k === ']';
      if (e.shiftKey) tex.brush.hard = Math.min(1, Math.max(0, tex.brush.hard + (up2 ? 0.1 : -0.1)));
      else tex.brush.size = Math.min(1000, Math.max(1, Math.round(tex.brush.size * (up2 ? 1.15 : 1 / 1.15) + (up2 ? 1 : -1))));
      tex.buildBrushKnobs(); tex.draw(); return; }
    const tool = ({ b: 'brush', g: 'fill', p: 'pick', i: 'island' } as Record<string, Tool>)[k];
    if (tool) { tex.ui.tool = tool; tex.buildTools(); tex.draw(); return; }
    if (k === 'e') { tex.chooseBrush(tex.brush.tool === 'erase' ? (tex.lastPaintBrush ?? 'basic/hard-round') : 'erasers/eraser-hard'); return; }
    if (k === 'x') { [tex.ui.fg, tex.ui.bg] = [tex.ui.bg, tex.ui.fg]; tex.buildColour(); tex.saveUi(); return; }
    if (k === 'f') { tex.view.zoom = 1; tex.view.panX = tex.view.panY = 0; tex.draw(); tex.lb?.frame(); return; }
    if (k === 'w' || k === 't') { if (!e.repeat) (k === 'w' ? wireBtn : tileBtn).click(); return; }
  });

  window.addEventListener('keyup', (e) => { if (e.key === ' ') tex.space = false; });
}
