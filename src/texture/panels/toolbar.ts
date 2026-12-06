// TEXTURE panel, toolbar
// Owns the Tools, Brush and Colour boxes.
import { mapInfo, BLENDS, Blend, MapId, MAPS } from '../set';
import { CATS } from '../library';
import { TOOL_NAMES, Brush, BrushTool } from '../brush';
import { TIP_KINDS, TipKind, GRAIN_KINDS, GrainKind, addUserTip } from '../tips';
import { askText } from '../../ui/dialog';
import { lum } from '../composite';
import { Ctx, MY_BRUSHES } from './context';

export function toolbarPanel(tex: Ctx) {
  Object.assign(tex, { buildTools, chooseBrush, buildBrush, buildBrushKnobs, saveMyBrush, tipFromPicture, buildColour });
  tex.TOOLS = [
    ['brush', 'Brush', 'Paint with the chosen brush (B). Every brush can paint several maps at once.'],
    ['fill', 'Fill', 'Fill by colour, a whole UV island, or the whole layer (G)'],
    ['gradient', 'Gradient', 'Drag a line: colour to background colour (or to see-through)'],
    ['pick', 'Pick', 'Pick a colour or a material value off the map you are looking at (P, or Alt+click with any tool)'],
    ['island', 'Islands', 'Click UV islands to paint only inside them (Shift adds). Needs your model loaded (I)'],
    ['place', 'Place', 'Place a pasted or imported picture with the transform handles'],
  ];

  function buildTools() {
    tex.lb?.setMouse();
    const extra: Node[] = [];
    if (tex.ui.tool === 'fill') extra.push(tex.select('Fill', [['similar', 'By colour'], ['island', 'A whole UV island'], ['layer', 'The whole layer']], tex.ui.fillMode, (v) => { tex.ui.fillMode = v; tex.saveUi(); tex.buildTools(); }),
      ...(tex.ui.fillMode === 'similar' ? [tex.slider({ label: 'Tolerance', min: 0, max: 1, step: 0.01, get: () => tex.ui.tolerance, put: (v) => { tex.ui.tolerance = v; tex.saveUi(); }, help: 'How alike a colour must be to fill' }), tex.tick('Touching only', tex.ui.contiguous, (v) => { tex.ui.contiguous = v; tex.saveUi(); }, 'Off: every similar pixel anywhere')] : []));
    if (tex.ui.tool === 'gradient') extra.push(tex.select('Gradient to', [['bg', 'Background colour'], ['clear', 'See-through']], tex.ui.gradTo, (v) => { tex.ui.gradTo = v; tex.saveUi(); }));
    tex.fill(tex.toolBox, tex.el('div', { class: 'row wrap' }, ...tex.TOOLS.map(([t, n, h]) => tex.key(n, tex.ui.tool === t, () => { tex.ui.tool = t; tex.saveUi(); tex.buildTools(); tex.draw(); }, h))),
      tex.row(tex.tick('Mirror ↔', tex.ui.mirrorX, (v) => { tex.ui.mirrorX = v; tex.saveUi(); }, 'Paint the mirror image across the middle too'), tex.tick('Mirror ↕', tex.ui.mirrorY, (v) => { tex.ui.mirrorY = v; tex.saveUi(); }, 'Mirror top to bottom')),
      ...extra);
  }

  tex.lastPaintBrush = null;

  function chooseBrush(id: string) {
    const b = tex.allBrushes().find((x) => x.id === id); if (!b) return;
    if (tex.brush.tool !== 'erase') tex.lastPaintBrush = tex.brush.id;
    const keepSize = tex.brush.size; tex.brush = { ...b }; if (b.cat === tex.brush.cat && false) tex.brush.size = keepSize;
    tex.ui.brushId = id; tex.ui.brushCat = b.cat; if (tex.ui.tool !== 'brush') tex.ui.tool = 'brush';
    if (b.into) tex.status(`${b.name}: paints ${b.into.map((m) => mapInfo(m).name).join(' + ')}${b.into.some((m) => !tex.s.maps.includes(m)) ? ' (switch the missing maps on in Texture set to see them)' : ''}.`);
    tex.saveUi(); tex.buildBrush(); tex.buildTools(); tex.draw();
  }

  tex.brushList = tex.el('div', { class: 'tex-brushes' });

  tex.knobs = tex.el('div');

  function buildBrush() {
    const cats = [...CATS, ...(tex.myBrushes.length ? ['My brushes'] : [])];
    tex.brushList.replaceChildren(...tex.allBrushes().filter((b) => b.cat === tex.ui.brushCat).map((b) => tex.key(b.name, b.id === tex.brush.id, () => tex.chooseBrush(b.id), `${TOOL_NAMES[b.tool]}${b.into ? ' · paints ' + b.into.join(', ') : ''}`, 'tex-brush')));
    tex.fill(tex.brushBox, tex.select('Folder', cats.map((c) => [c, c] as [string, string]), tex.ui.brushCat, (v) => { tex.ui.brushCat = v; tex.saveUi(); tex.buildBrush(); }, `${tex.allBrushes().length} brushes in ${cats.length} folders`),
      tex.brushList, tex.el('div', { class: 'small' }, `${tex.brush.name} · ${TOOL_NAMES[tex.brush.tool]}`), tex.knobs,
      tex.row(tex.key('Save as my brush', false, tex.saveMyBrush, 'Keep this brush with your changes in My brushes'), tex.key('Brush tip from picture', false, tex.tipFromPicture, 'Make a brush tip from a picture (white = paint, black = none)'),
        ...(tex.brush.cat === 'My brushes' ? [tex.key('Delete', false, () => { tex.myBrushes = tex.myBrushes.filter((b) => b.id !== tex.brush.id); localStorage.setItem(MY_BRUSHES, JSON.stringify(tex.myBrushes)); tex.chooseBrush('basic/hard-round'); }, 'Delete this brush of yours')] : [])));
    tex.buildBrushKnobs();
  }

  tex.showMore = false;

  function buildBrushKnobs() {
    const b = tex.brush, n = (label: string, k: keyof Brush, min: number, max: number, st: number, help: string) => tex.slider({ label, min, max, step: st, get: () => b[k] as number, put: (v) => { (b as unknown as Record<string, number>)[k] = v; }, help });
    const main = [n('Size', 'size', 1, 1000, 1, 'Brush size in texture pixels ([ ])'), n('Opacity', 'opacity', 0, 1, 0.01, 'The most one stroke can cover'), n('Flow', 'flow', 0.01, 1, 0.01, 'How fast paint builds up within a stroke'),
      n('Hardness', 'hard', 0, 1, 0.01, 'Soft to hard edge (Shift+[ ])'), n('Spacing', 'spacing', 0.01, 2, 0.01, 'Gap between dabs, as a share of the size'),
      tex.select('Blend', BLENDS.map(([v, t]) => [v, t] as [Blend, string]), b.blend, (v) => { b.blend = v; }, 'How the paint mixes with what is on the layer')];
    if (['smudge', 'blur', 'sharpen', 'dodge', 'burn', 'sponge', 'saturate', 'noise', 'wet'].includes(b.tool)) main.push(n('Strength', 'strength', 0, 1, 0.01, 'How strongly the tool works'));
    if (b.tool === 'wet') main.push(n('Wetness', 'wet', 0, 1, 0.01, 'How much colour it picks up from the picture'));
    if (b.tool === 'dodge' || b.tool === 'burn') main.push(tex.select('Range', [['shadows', 'Shadows'], ['mids', 'Mid-tones'], ['highlights', 'Highlights']], b.range, (v) => { b.range = v; }));
    const more = tex.showMore ? [
      tex.select('Tip', TIP_KINDS.map(([v, t]) => [v, t] as [TipKind, string]), b.tip, (v) => { b.tip = v; }, 'The shape of one dab'),
      tex.select('Tool', (Object.keys(TOOL_NAMES) as BrushTool[]).map((t) => [t, TOOL_NAMES[t]] as [BrushTool, string]), b.tool, (v) => { b.tool = v; tex.buildBrushKnobs(); }, 'What the brush does'),
      n('Roundness', 'round', 0.05, 1, 0.01, 'Squash the tip'), n('Angle', 'angle', -180, 180, 1, 'Turn the tip (degrees)'), tex.tick('Follow the stroke', b.follow, (v) => { b.follow = v; }, 'Turn the tip with the stroke direction'),
      n('Pressure → size', 'pSize', 0, 1, 0.05, 'How much pen pressure changes the size'), n('Pressure → opacity', 'pOpacity', 0, 1, 0.05, 'How much pen pressure changes the opacity'), n('Pressure → flow', 'pFlow', 0, 1, 0.05, 'How much pen pressure changes the flow'),
      n('Scatter', 'jScatter', 0, 4, 0.05, 'Spread dabs away from the stroke'), n('Count', 'count', 1, 16, 1, 'Dabs per spacing step'), n('Size jitter', 'jSize', 0, 1, 0.05, 'Random size'), n('Angle jitter', 'jAngle', 0, 1, 0.05, 'Random turn'),
      n('Roundness jitter', 'jRound', 0, 1, 0.05, 'Random squash'), n('Opacity jitter', 'jOpacity', 0, 1, 0.05, 'Random opacity'), n('Hue jitter', 'jHue', 0, 1, 0.01, 'Random hue per dab'), n('Saturation jitter', 'jSat', 0, 1, 0.01, 'Random saturation'), n('Lightness jitter', 'jLight', 0, 1, 0.01, 'Random lightness'),
      tex.select('Grain', GRAIN_KINDS.map(([v, t]) => [v, t] as [GrainKind, string]), b.grain, (v) => { b.grain = v; }, 'A texture the paint catches on (tiles)'), n('Grain scale', 'grainScale', 0.1, 8, 0.1, 'Size of the grain'), n('Grain depth', 'grainDepth', 0, 1, 0.05, 'How much the grain shows'),
      tex.tick('Build up while held', b.build, (v) => { b.build = v; }, 'Like an airbrush: keeps adding while you hold still'), tex.tick('Pixel (no smoothing)', b.pixel, (v) => { b.pixel = v; }, 'Hard pixel edges, for pixel art and retro'),
      n('Random seed', 'seed', 1, 999, 1, 'Change it for a different random pattern'),
    ] : [];
    const reset = tex.key('Reset brush', false, () => { const was = tex.allBrushes().find((x) => x.id === tex.brush.id); if (!was) return; const tool = tex.ui.tool; tex.brush = { ...was }; tex.ui.tool = tool; tex.buildBrushKnobs(); tex.status(`${tex.brush.name}: back to its own settings.`); }, 'Put every setting of this brush back to how it comes (or how you saved it in My brushes)');
    tex.knobs.replaceChildren(...main, tex.row(tex.key(tex.showMore ? 'Fewer settings ▲' : 'All brush settings ▼', false, () => { tex.showMore = !tex.showMore; tex.buildBrushKnobs(); }), reset), ...more);
  }

  async function saveMyBrush() {
    const name = await askText('Save brush', 'Name for your brush:', `${tex.brush.name} (mine)`); if (!name) return;
    const b: Brush = { ...tex.brush, name, cat: 'My brushes', id: `my/${Date.now()}` };
    tex.myBrushes.push(b); localStorage.setItem(MY_BRUSHES, JSON.stringify(tex.myBrushes)); tex.ui.brushCat = 'My brushes'; tex.chooseBrush(b.id);
  }

  function tipFromPicture() {
    tex.pickFile('image/*', async (f) => {
      const bm = await createImageBitmap(f), c = document.createElement('canvas'); c.width = c.height = 128; const q = c.getContext('2d')!;
      const k = Math.min(128 / bm.width, 128 / bm.height); q.drawImage(bm, (128 - bm.width * k) / 2, (128 - bm.height * k) / 2, bm.width * k, bm.height * k);
      const d = q.getImageData(0, 0, 128, 128).data, a = new Float32Array(128 * 128);
      for (let i = 0; i < a.length; i++) a[i] = lum(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) / 255 * d[i * 4 + 3] / 255;
      const name = f.name.replace(/\.[^.]+$/, ''); addUserTip(name, a);
      tex.brush = { ...tex.brush, tip: 'image', image: name, name: `Tip: ${name}` }; tex.buildBrush(); tex.status(`Brush tip made from ${f.name}. Save as my brush to keep it.`);
    });
  }

  function buildColour() {
    const has = (m: MapId) => tex.s.maps.includes(m);
    const v = (label: string, k: 'height' | 'rough' | 'metal' | 'ao', help: string) => tex.slider({ label, min: 0, max: 1, step: 0.01, get: () => tex.ui[k], put: (x) => { tex.ui[k] = x; tex.saveUi(); }, help });
    const into = tex.el('div', { class: 'row wrap' }, ...tex.s.maps.map((m) => tex.tick(mapInfo(m).short, tex.ui.into.includes(m), (on) => { tex.ui.into = MAPS.map((x) => x.id).filter((id) => id === m ? on : tex.ui.into.includes(id)); tex.saveUi(); }, `Paint into ${mapInfo(m).name}`)));
    tex.fill(tex.colourBox,
      tex.row(tex.colourIn('Colour', tex.ui.fg, (c) => { tex.ui.fg = c; tex.saveUi(); }, 'Paint colour (X swaps with the background)'), tex.colourIn('Background', tex.ui.bg, (c) => { tex.ui.bg = c; tex.saveUi(); }, 'Second colour: gradients, generators, pattern stamp'), tex.key('⇄', false, () => { [tex.ui.fg, tex.ui.bg] = [tex.ui.bg, tex.ui.fg]; tex.saveUi(); tex.buildColour(); }, 'Swap (X)')),
      ...(has('height') ? [v('Height', 'height', 'What brushes paint into Height: above 50 % raises, below sinks')] : []),
      ...(has('rough') ? [v('Roughness', 'rough', 'What brushes paint into Roughness: 0 glossy, 1 matt')] : []),
      ...(has('metal') ? [v('Metal', 'metal', 'What brushes paint into Metal: 0 not metal, 1 bare metal')] : []),
      ...(has('ao') ? [v('Occlusion', 'ao', 'What brushes paint into AO: 1 open, 0 fully tucked away')] : []),
      ...(has('emit') ? [tex.colourIn('Glow colour', tex.ui.emit, (c) => { tex.ui.emit = c; tex.saveUi(); }, 'What brushes paint into Emission')] : []),
      tex.el('div', { class: 'small' }, tex.brush.into ? `This brush paints ${tex.brush.into.map((m) => mapInfo(m).name).join(' + ')} by itself.` : 'Paint into (one stroke paints all ticked maps):'), into,
    );
  }
}
