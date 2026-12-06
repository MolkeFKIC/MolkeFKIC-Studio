// TEXTURE panel, painted
// Owns the Painted upgrades: era palette packs, the full-range colour picker, the pixel grid and Shift lines.
// It adds to the Colour box and the sheet from outside, so painting.ts, toolbar.ts and viewport.ts stay as they are.
// Start it after toolbarPanel (it wraps tex.buildColour) and viewportPanel (it wraps tex.drawNow).
import { PACKS, packById } from '../palette';
import { buildPicker } from '../picker';
import { GRID_SIZES, gridLines, lineEnds } from '../pixelgrid';
import { rgbHex } from '../composite';
import { Ctx } from './context';

const STORE = 'studiocg.texture.painted';
interface Opts { pack: string; picker: boolean; grid: boolean; cell: number; snap: boolean }

export function paintedPanel(tex: Ctx) {
  const o: Opts = { pack: PACKS[0].id, picker: false, grid: false, cell: 8, snap: false };
  try { Object.assign(o, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch { /* keep the defaults */ }
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(o)); } catch { /* */ } };
  let last: { x: number; y: number } | null = null;   // where the last stroke ended: Shift lines start here
  let shift = false;

  // ---------- the Colour box ----------
  const buildColourBase = tex.buildColour;
  tex.buildColour = () => { buildColourBase(); tex.colourBox.append(section()); };

  function section(): HTMLElement {
    const pack = packById(o.pack);
    const swatches = tex.el('div', { class: 'tex-pal' }, ...pack.colours.map((c) => tex.el('span', {
      title: `${rgbHex(c)}: click paints with it, Shift+click or right-click sets the background`, style: `background:${rgbHex(c)}`,
      onclick: (e: MouseEvent) => { if (e.shiftKey) tex.ui.bg = c.slice(); else tex.ui.fg = c.slice(); tex.saveUi(); tex.buildColour(); },
      oncontextmenu: (e: MouseEvent) => { e.preventDefault(); tex.ui.bg = c.slice(); tex.saveUi(); tex.buildColour(); },
    })));
    const pick = tex.el('div');
    if (o.picker) buildPicker(pick, () => tex.ui.fg, (c) => { tex.ui.fg = c; tex.saveUi(); });
    return tex.el('div', {},
      tex.select('Palette', PACKS.map((p) => [p.id, `${p.name} (${p.colours.length})`] as [string, string]), o.pack, (v) => { o.pack = v; save(); tex.buildColour(); }, 'Colours of a period machine. They are only a shelf: brushes still paint any colour.'),
      tex.el('div', { class: 'small' }, pack.note), swatches,
      tex.key(o.picker ? 'Colour picker ▲' : 'Colour picker ▼', false, () => { o.picker = !o.picker; save(); tex.buildColour(); }, 'Pick any colour: square for shade, strip for hue, boxes for red, green, blue and hex'), pick,
      tex.row(tex.tick('Pixel grid', o.grid, (v) => { o.grid = v; save(); tex.draw(); }, 'Lines over the sheet, one cell wide as chosen. Hidden when the cells would be under 4 screen pixels'),
        tex.select('Cell', GRID_SIZES.map((n) => [n, `${n} px`] as [number, string]), o.cell, (v) => { o.cell = v; save(); tex.draw(); }, 'Grid cell size in texture pixels')),
      tex.tick('Shift lines snap to the grid', o.snap, (v) => { o.snap = v; save(); tex.draw(); }, 'Both ends of a Shift line land on the middle of a grid cell'),
      tex.el('div', { class: 'small' }, 'Shift+click draws a straight line from where your last stroke ended.'));
  }

  // ---------- Shift lines ----------
  const wrap = (p: { x: number; y: number }) => ({ x: tex.wrapX() ? ((p.x % tex.s.w) + tex.s.w) % tex.s.w : p.x, y: tex.wrapY() ? ((p.y % tex.s.h) + tex.s.h) % tex.s.h : p.y });
  const lineMode = (e: { shiftKey: boolean; altKey?: boolean }) => e.shiftKey && !e.altKey && tex.ui.tool === 'brush' && !tex.space && !tex.floating && !tex.pickMetal;

  // Capture phase: this runs before the sheet's own pointerdown, which a Shift line replaces.
  tex.canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !lineMode(e)) return;
    e.stopImmediatePropagation(); tex.canvas.focus();
    const { a, b } = lineEnds(last, wrap(tex.toTex(e)), o.snap, o.cell);
    if (!tex.beginStroke(a.x, a.y, 1)) return;
    tex.stroke!.st.to(b.x, b.y, 1); tex.flushStroke(); tex.endStroke(); last = b;
  }, true);
  // Bubble phase: after the sheet starts an ordinary stroke, follow it so the next Shift line knows where it ended.
  tex.canvas.addEventListener('pointerdown', (e) => { if (tex.painting && e.button === 0) last = wrap(tex.toTex(e)); });
  tex.canvas.addEventListener('pointermove', (e) => {
    if (tex.painting) last = wrap(tex.toTex(e));
    if (e.shiftKey !== shift) { shift = e.shiftKey; tex.draw(); }
  });
  const key = (e: KeyboardEvent) => { if (e.key === 'Shift' && e.shiftKey !== shift && !tex.root.hidden) { shift = e.shiftKey; tex.draw(); } };
  window.addEventListener('keydown', key); window.addEventListener('keyup', key);

  // ---------- drawn over the sheet ----------
  const drawBase = tex.drawNow;
  tex.drawNow = () => {
    drawBase();
    const G = tex.geom(), g = tex.g;
    if (o.grid) {
      g.strokeStyle = 'rgba(255,255,255,0.28)'; g.lineWidth = 1; g.beginPath();
      for (const [x0, y0, x1, y1] of gridLines(tex.s.w, tex.s.h, o.cell, G, tex.canvas.width, tex.canvas.height)) { g.moveTo(x0, y0); g.lineTo(x1, y1); }
      g.stroke();
    }
    if (shift && last && tex.hover && lineMode({ shiftKey: true })) {
      const { a, b } = lineEnds(last, tex.hover, o.snap, o.cell), pa = [G.x0 + a.x * G.sc, G.y0 + a.y * G.sc], pb = [G.x0 + b.x * G.sc, G.y0 + b.y * G.sc];
      g.strokeStyle = '#E406A2'; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(pa[0], pa[1]); g.lineTo(pb[0], pb[1]); g.stroke(); g.setLineDash([]);
    }
  };
}
