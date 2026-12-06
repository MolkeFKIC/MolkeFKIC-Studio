// PAINT mode: the classic TV paint system, worked with the pen on one monitor.
// The menu strip and the palette sit along the bottom of the picture as on the real machine:
// a stroke sideways off the picture brings up the menu, a stroke downwards brings up the palette
// (DPB 7000 brochure). Layout, key colours and key names are measured from video frames of a working
// machine (the Paintbox classic video reference, not in the public repo). See docs/caption-paint/hardware-spec-d8800-paintbox.md section 4.
import { Store, PW, PH, PA, YCC, hexToYcc, yccToHex } from './store';
import { BrushState, Style, STYLES, HARDNESS, Stroke, dab, strength } from './brush';
import { Shape, SHAPES, Pt, constrain, outline, strokeOutline, fillOutline } from './graphics';
import { Cutout, Edge, EDGES, DIRS, FACES, TextSet, cutFromPicture, setText, styled, place, loadFonts, canvas } from './cutout';
import * as Lib from './library';
import { zip } from './zip';
import { palLook, pngBlob, download } from '../machine/output';
import S from './settings.json';
import { addToEdit } from '../edit/inbox';
import { addToCaption } from '../caption/inbox';
import * as Ly from './layers';
import * as Xf from '../ui/transform';
import { History, historyList } from '../ui/history';
import { layerList, LayerRow } from '../ui/layerlist';
import { log, logSettings, showProblem } from '../log';
import { resetDocks } from '../ui/layout';

// ---------- the screen ----------
const DW = 1536, DH = 1152;                 // the monitor canvas
const SX = DW / PW, SY = DH / PH;           // stored pixel -> canvas
const COL = { mode: 24, c1: 158, c2: 238.5, c3: 319, c4: 399.5, r1: 507, r2: 614.5 };
const KW = 78, MODE_W = 105, RW = 105;
const C = {
  key: '#c6c7c2', text: '#111111', pink: '#f2948a', cursor: '#ffe600',
};

type Mode = 'PAINTING' | 'GRAPHICS' | 'EFFECTS' | 'PASTEUP' | 'ANIMATION' | 'LIBRARY';
const MODES: Mode[] = ['PAINTING', 'GRAPHICS', 'EFFECTS', 'PASTEUP', 'ANIMATION', 'LIBRARY'];
const LATER: Mode[] = ['EFFECTS'];

interface Key {
  x: number; y: number; w: number; h?: number; label: string;
  kind?: 'key' | 'value' | 'field' | 'swatch' | 'pot';
  on?: boolean; disabled?: boolean; colour?: string;
  act?: (e: { long: boolean }) => void; help: string; id?: string; tool?: boolean;
}

export function startPaint(root: HTMLElement, help: HTMLElement, palSetting: () => boolean, con: HTMLElement) {
  const screen = root.querySelector('canvas') as HTMLCanvasElement;
  screen.width = DW; screen.height = DH;
  const g = screen.getContext('2d')!;
  const picCanvas = canvas(PW, PH), pg = picCanvas.getContext('2d')!;
  const picImg = pg.createImageData(PW, PH);

  // ---------- machine state ----------
  const store = new Store();
  let restore = store.clone();
  const sten = new Uint8Array(PW * PH);
  let stenOn = false, stenRev = false, stenShow = false, drawSten = false;
  let mode: Mode = 'PAINTING';
  const brush: BrushState = { style: 'paint', size: S.brushSizes[1], colour: hexToYcc('#fefefa'), density: 100 };
  let sizeIdx = 1;
  const hardness: Record<Style, number> = { ...HARDNESS };
  let pots: string[] = loadPots();
  const MIX = { w: 450, h: 125 };   // the mixing area's pixel size, set by its box (sizeMix)
  let mix = new Store(MIX.w, MIX.h); mix.fill(hexToYcc('#fefefe'), 255);
  let shape: Shape = 'line', filled = false, straight = false, gridOn = false, gridSize = 16;
  let shapeA: Pt | null = null;
  // GRAPHICS bucket: 'fill' floods an area with the current colour, 'keyout' makes it see-through (key off).
  let bucket: 'off' | 'fill' | 'grad' | 'keyout' = 'off', fillTol = S.fillTolerance;
  // grad fill: the area and start point from the first touch, the end from the second; from the 'from' colour to the current colour
  let gradFrom = hexToYcc('#000055'), gradA: { p: Pt; area: Area | null } | null = null;
  type Cut = Cutout & { mask: HTMLCanvasElement; fill: string | null };
  let cut: Cut | null = null;
  let lastCut: Cut | null = null;
  let lasso: Pt[] | null = null;
  let edge: Edge = 'solid', edgeColour = '#000000', edgeSize = 4, edgeDir = 0, smear = false;
  let textOn = false, text = '';
  const ts: TextSet = { face: 0, height: 44, kern: 0, space: 0 };
  let typing: 'text' | 'title' | null = null;
  let browse = false, browsePage = 0, entries: Lib.Entry[] = [], deleteArmed = false;
  let zoom = 1, zc = { x: PW / 2, y: PH / 2 };
  // ANIMATION: frames held in the store, played at the PAL rate of 25 frames a second
  const MAX_FRAMES = 300;            // 12 seconds, the store of the 1990 Ramcorder add-on (stand-in, see spec)
  const frames: Store[] = [];
  // ghost (onion skin): which neighbouring frames show faintly through the one being drawn. Screen only, never exported.
  type Ghost = 'off' | 'back' | 'next' | 'both';
  const GHOSTS: Ghost[] = ['off', 'back', 'next', 'both'];
  let ghost: Ghost = 'off', ghostPct = S.ghostPercent, ghostTint = true;
  let frame = 0, flick = false, playing = false, playAt = 0, repeat = 2, loop = true;
  type Pose = { x: number; y: number; scale: number; angle: number };
  let moveFrom: Pose | null = null, moveTo: Pose | null = null, moveFrames = 25;
  type Snap = { s: Store; t: Uint8Array; L: Ly.Layer[]; sel: number | null; at: number; label: string };
  // undo, redo and the History list are shared with EDIT and CAPTION (src/ui/history.ts)
  const hist = new History<Snap>({ take: (l) => takeSnap(l), put: (u) => { putSnap(u); dirty = true; }, depth: () => S.undoDepth, say: (m) => say(m) });
  // the eraser: 'erase' rubs back to clean black with the key off (see-through in a key export);
  // 'restore' paints back the picture as last saved or called up (the "restore" brush of later machines).
  // The pen's eraser end (turn the pen over) always rubs out.
  let eraser: 'off' | 'erase' | 'restore' = 'off';
  const clean = new Store(); clean.fill(hexToYcc('#000000'), 0);
  const brushFor = (e: PointerEvent): BrushState => {
    const penEnd = e.pointerType === 'pen' && (e.buttons & 32) !== 0;
    const m = penEnd ? 'erase' : eraser;
    return { ...brush, erase: m === 'erase' ? clean : m === 'restore' ? restore : null };
  };
  const setEraser = (m: 'off' | 'erase' | 'restore') => {
    eraser = eraser === m ? 'off' : m;
    say(eraser === 'off' ? 'Eraser off: painting again.' : eraser === 'erase'
      ? `Eraser on: rubs back to black with the key off. It takes the shape of the ${brush.style === 'airbrush' ? 'air brush (soft)' : brush.style} brush; press harder to rub out more.`
      : 'Restore on: paints back the picture as it was last saved or called up.');
  };
  let hover: Pt | null = null, helpText = '', message = '';
  let stroke: Stroke | null = null;
  let dirty = true, lookDirty = true, look: HTMLCanvasElement | null = null;

  function loadPots(): string[] {
    try { const p = JSON.parse(localStorage.getItem('fkic.pots') || ''); if (Array.isArray(p) && p.length === 35) return p; } catch { /* */ }
    return S.pots.slice();
  }
  const savePots = () => { try { localStorage.setItem('fkic.pots', JSON.stringify(pots)); } catch { /* */ } };
  // Two palettes: the STANDARD pots (fixed, from settings.json) and YOUR pots (fill and change them).
  // The real machine kept palettes in its library and called them back; this keeps a fixed one always to hand.
  // which pots are up: the standard pots, your own, or one of the game's preset palettes (settings.json presetPalettes)
  const PRESETS = S.presetPalettes as Record<string, string[]>;
  let potSet = 'standard';
  try { const v = localStorage.getItem('fkic.potset'); if (v && (v === 'own' || PRESETS[v])) potSet = v; } catch { /* */ }
  const setPotSet = (v: string) => { potSet = v; try { localStorage.setItem('fkic.potset', v); } catch { /* */ } };
  let recent: string[] = [], lastColour = '';
  let potUndo: { i: number; hex: string } | null = null;
  const colourHex = () => yccToHex(brush.colour);
  const say = (m: string, problem = false) => { message = m; showHelp(); if (problem) { log.warn('PAINT', m); if (logSettings.popups) showProblem({ title: 'PAINT: a problem', text: m }); } };
  function showHelp() { help.textContent = message || helpText || ' '; }
  const takeSnap = (label = ''): Snap => ({ s: store.clone(), t: sten.slice(), L: layers.map(Ly.snapLayer), sel, at: picAt, label });
  const putSnap = (u: Snap) => { store.copyFrom(u.s); sten.set(u.t); layers = u.L.map((l) => ({ ...Ly.snapLayer(l), ver: Ly.nv() })); sel = u.sel; picAt = u.at; };
  /** what the History list calls a step, in plain words */
  function autoLabel() {
    const L = selLayer();
    if (L) return ltool === 'paint' ? `${lpaint === 'mask' ? 'Masked' : 'Painted on'} ${L.name}` : `${({ move: 'Moved', rotate: 'Turned', skew: 'Skewed', persp: 'Perspective on', warp: 'Warped', crop: 'Cropped', paint: 'Painted on' } as Record<LTool, string>)[ltool]} ${L.name}`;
    return ({ PAINTING: `Painted (${brush.style})`, GRAPHICS: 'Graphics on the picture', PASTEUP: 'Paste-up on the picture', ANIMATION: 'Animation', LIBRARY: 'Library', EFFECTS: 'Effects' } as Record<string, string>)[mode] ?? 'Changed the picture';
  }
  const snap = (label?: string) => hist.push(label ?? autoLabel());
  const doUndo = () => { hist.back(); };
  const doRedo = () => { hist.forward(); };
  // each animation frame keeps its own undo and redo, so changing frame never wipes them
  const frameHist = new WeakMap<Store, { u: Snap[]; r: Snap[] }>();
  // ---------- selection (MolkeFKIC, 3 Dec 2026): a box or lasso every tool keeps inside. An app extra beside the stencil. ----------
  let selTool: 'off' | 'box' | 'lasso' = 'off', selPoly: Pt[] | null = null, selInv = false, selDraft: Pt[] | null = null;
  let selMask: Uint8Array | null = null;
  function setSel(poly: Pt[] | null, inv = false) {
    selPoly = poly && poly.length > 2 ? poly : null; selInv = selPoly ? inv : false; selMask = null;
    if (selPoly) {   // the selection as a soft-edged mask over the frame (for everything that works on the picture itself)
      const c = canvas(PW, PH), cg = c.getContext('2d')!;
      if (selInv) { cg.fillStyle = '#fff'; cg.fillRect(0, 0, PW, PH); cg.globalCompositeOperation = 'destination-out'; }
      cg.fillStyle = '#fff'; cg.beginPath(); selPoly.forEach((q, i) => (i ? cg.lineTo(q.x, q.y) : cg.moveTo(q.x, q.y))); cg.closePath(); cg.fill();
      const d = cg.getImageData(0, 0, PW, PH).data; selMask = new Uint8Array(PW * PH);
      for (let i = 0; i < selMask.length; i++) selMask[i] = d[i * 4 + 3];
    }
    viewDirty = true;
  }
  /** the selection as a clip in a layer's own pixels (null = no selection) */
  const selClip = (L: Ly.Layer, cv: HTMLCanvasElement) => (selPoly ? Ly.clipFor(L, cv, selPoly, selInv) : null);
  const protect = (x: number, y: number) => {
    const sm = selMask ? selMask[y * PW + x] / 255 : 1;
    if (!stenOn) return sm;
    const s = sten[y * PW + x] / 255;
    return (stenRev ? s : 1 - s) * sm;
  };
  const markLook = () => { lookDirty = true; dirty = true; };

  // ---------- values (sliders in the left panel) ----------
  interface Val { label: string; get: () => number; set: (v: number) => void; min: number; max: number; def?: () => number; undo?: string }
  const VALS: Record<string, Val> = {
    height: { label: 'height', get: () => ts.height, set: (v) => { ts.height = v; }, min: 8, max: 400 },
    kern: { label: 'kern', get: () => ts.kern, set: (v) => { ts.kern = v; }, min: -20, max: 60 },
    space: { label: 'space', get: () => ts.space, set: (v) => { ts.space = v; }, min: -20, max: 100 },
    size: { label: 'size', get: () => Math.round((cut?.scale ?? 1) * 100), set: (v) => { if (cut) { cut.scale = v / 100; } }, min: 5, max: 800 },
    angle: { label: 'angle', get: () => Math.round(cut?.angle ?? 0), set: (v) => { if (cut) cut.angle = v; }, min: -360, max: 360 },
    edge: { label: '', get: () => edgeSize, set: (v) => { edgeSize = v; markLook(); }, min: 1, max: 24 },
    tol: { label: 'tolerance', get: () => fillTol, set: (v) => { fillTol = v; }, min: 0, max: 255, def: () => S.fillTolerance },
    grid: { label: 'grid', get: () => gridSize, set: (v) => { gridSize = v; }, min: 2, max: 144 },
    repeat: { label: 'repeat', get: () => repeat, set: (v) => { repeat = v; }, min: 1, max: 25 },
    mframes: { label: 'frames', get: () => moveFrames, set: (v) => { moveFrames = v; }, min: 2, max: MAX_FRAMES },
    bsize: { label: 'size', get: () => Math.round(brush.size), set: (v) => { brush.size = v; sizeIdx = S.brushSizes.indexOf(v); }, min: 1, max: 160 },
    lop: { label: 'opacity', get: () => selLayer()?.opacity ?? 100, set: (v) => { const L = selLayer(); if (L) { L.opacity = v; dirty = true; } }, min: 0, max: 100, undo: 'Opacity of' },
    // fix 5: the chosen layer's place, size and turn as numbers (picture pixels across, TV lines down, degrees)
    lx: { label: 'x', get: () => Math.round(geo()?.x ?? 0), set: (v) => setGeo('x', v), min: -720, max: 1440, undo: 'Moved' },
    ly: { label: 'y', get: () => Math.round(geo()?.y ?? 0), set: (v) => setGeo('y', v), min: -576, max: 1152, undo: 'Moved' },
    lw: { label: 'width', get: () => Math.round(geo()?.w ?? 0), set: (v) => setGeo('w', v), min: 1, max: 4000, undo: 'Sized' },
    lh: { label: 'height', get: () => Math.round(geo()?.h ?? 0), set: (v) => setGeo('h', v), min: 1, max: 4000, undo: 'Sized' },
    la: { label: 'angle', get: () => Math.round(geo()?.a ?? 0), set: (v) => setGeo('a', v), min: -180, max: 180, undo: 'Turned' },
    tlh: { label: 'height', get: () => selLayer()?.text?.height ?? 44, set: (v) => tset({ height: v }), min: 8, max: 400 },
    tlk: { label: 'kern', get: () => selLayer()?.text?.kern ?? 0, set: (v) => tset({ kern: v }), min: -20, max: 60 },
    tls: { label: 'space', get: () => selLayer()?.text?.space ?? 0, set: (v) => tset({ space: v }), min: -20, max: 100 },
    tle: { label: 'edge size', get: () => selLayer()?.text?.edgeSize ?? 4, set: (v) => tset({ edgeSize: v }), min: 1, max: 24 },
    trace: { label: 'trace %', get: () => traceOpacity, set: (v) => { traceOpacity = v; }, min: 5, max: 100 },
    hard: { label: 'hardness', get: () => hardness[brush.style], set: (v) => { hardness[brush.style] = v; brush.hardness = v; }, min: 0, max: 100, def: () => HARDNESS[brush.style] },
    density: { label: 'density', get: () => brush.density ?? 100, set: (v) => { brush.density = v; }, min: 1, max: 100, def: () => 100 },
    persp: { label: 'prspctve', get: () => Math.round(cut?.persp ?? 0), set: (v) => { if (cut) { cut.persp = v; } }, min: -90, max: 90 },
    ghost: { label: 'ghost %', get: () => ghostPct, set: (v) => { ghostPct = v; }, min: 5, max: 80 },
    goto: { label: 'frame', get: () => frame + 1, set: (v) => { goFrame(v - 1); }, min: 1, max: MAX_FRAMES },
  };
  const VAL_HELP: Record<string, string> = {
    hard: 'hardness: how hard the brush edge is, 0 (soft as the air brush) to 100 (crisp). Each style remembers its own.',
    density: 'density: how much paint each stroke lays down, 1 to 100% (later machines\' brush menu). Lower it for gentle glazes; pressure still counts.',
    persp: 'prspctve: tilt the cut-out back into the picture (plus) or forward (minus), -90 to 90. Text lying on the floor, a sign seen at an angle.',
    tol: 'tolerance: how different a neighbouring pixel can be and still be filled (0 = only the exact colour). Raise it to swallow soft text edges.',
    ghost: 'ghost %: how strongly the ghost frames show, 5 to 80.',
  };
  /** the chosen layer's middle (stored pixels / lines), size along its own sides and turn (degrees) */
  function geo() {
    const L = selLayer(); if (!L) return null;
    const c = Ly.corners(L).map(D), m = Ly.centre(L);
    return { x: m.x, y: m.y, w: Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) / PA, h: Math.hypot(c[3].x - c[0].x, c[3].y - c[0].y), a: Math.atan2(c[1].y - c[0].y, c[1].x - c[0].x) * 180 / Math.PI };
  }
  function setGeo(k: 'x' | 'y' | 'w' | 'h' | 'a', v: number) {
    const L = selLayer(), G = geo(); if (!L || !G || L.locked) return;
    const c = Ly.corners(L).map(D), m = D(Ly.centre(L)), ex = { x: c[1].x - c[0].x, y: c[1].y - c[0].y }, ey = { x: c[3].x - c[0].x, y: c[3].y - c[0].y };
    const det = ex.x * ey.y - ex.y * ey.x || 1e-9;
    const f = (q: Pt): Pt => {
      if (k === 'x') return { x: q.x + (v - G.x) * PA, y: q.y };
      if (k === 'y') return { x: q.x, y: q.y + v - G.y };
      const dx = q.x - m.x, dy = q.y - m.y;
      if (k === 'a') { const t = (v - G.a) * Math.PI / 180, cs = Math.cos(t), sn = Math.sin(t); return { x: m.x + dx * cs - dy * sn, y: m.y + dx * sn + dy * cs }; }
      let a = (dx * ey.y - dy * ey.x) / det, b = (ex.x * dy - ex.y * dx) / det;
      const lock = aspectLock;
      if (k === 'w') { const r = v / (G.w || 1); a *= r; if (lock) b *= r; } else { const r = v / (G.h || 1); b *= r; if (lock) a *= r; }
      return { x: m.x + a * ex.x + b * ey.x, y: m.y + a * ex.y + b * ey.y };
    };
    L.pts = L.pts.map((q) => U(f(D(q)))); L.ver = Ly.nv();
  }
  function resetTool() {
    brush.density = 100; hardness[brush.style] = HARDNESS[brush.style]; brush.hardness = HARDNESS[brush.style]; fillTol = S.fillTolerance;
    say(`${brush.style} brush back to the usual settings.`);
  }
  /** one undo step for a run of the same change (dragging a slider, tapping − / + or the arrow keys) */
  const snapOnce = (label: string) => hist.once(label);

  function tset(c: Partial<Ly.TextLook>) { const L = selLayer(); if (!L?.text) return; Object.assign(L.text, c); retext(L); dirty = true; }
  function setVal(id: string, v: number) {
    const d = VALS[id]; d.set(Math.max(d.min, Math.min(d.max, Math.round(v))));
    if (id === 'height' || id === 'kern' || id === 'space') markLook();
    dirty = true;
  }
  const valueKey = (id: string, x: number, r: number, w = KW): Key => ({
    x, y: r, w, kind: 'value', id, label: VALS[id].label || 'edge size',
    help: (VAL_HELP[id] ?? `${VALS[id].label || 'edge size'}:`) + ' Drag the slider, use − / +, or type a number.',
  });

  // ---------- the menu keys (shown in the left panel) ----------
  function keys(): Key[] {
    const k: Key[] = MODES.map((m, i) => ({
      x: COL.mode, y: i, w: MODE_W, label: m, on: mode === m, disabled: LATER.includes(m),
      help: LATER.includes(m) ? `${m}: comes in a later stage of the build.` : `${m} menu.`,
      act: () => { if (!LATER.includes(m)) { mode = m; typing = null; textOn = false; browse = m === 'LIBRARY' && browse; shapeA = null; gradA = null; } },
    }));
    const label = (x: number, r: number, l: string, on: boolean, help: string, act: () => void, w = KW): Key => ({ x, y: r, w, label: l, on, help, act });
    if (mode === 'PAINTING') {
      STYLES.forEach((s, i) => k.push(label(COL.c1, i, s === 'airbrush' ? 'air brush' : s, brush.style === s && !drawSten, ({
        paint: 'paint: like oils. Light pressure mixes, heavy pressure lays solid colour.',
        wash: 'wash: like water colour. Changes the colour but never hides the detail underneath.',
        shade: 'shade: changes brightness only, keeping the colour underneath (tint and shade).',
        chalk: 'chalk: like chalk or crayon on textured paper. Press harder to fill the grain.',
        airbrush: 'air brush: soft spray. Keeps spraying while you hold the pen still.',
        solid: 'solid: full colour in one go, whatever the pressure. Crisp, flat colour for graphics and logos (not a machine style).',
      } as Record<Style, string>)[s], () => { brush.style = s; brush.hardness = hardness[s]; drawSten = false; if (eraser !== 'off') { eraser = 'off'; say('Eraser off: painting again.'); } })));
      k.push(label(COL.c3, 0, 'erase', eraser === 'erase', 'erase: rub out back to black, key off (see-through in "export key"). Uses the shape of the chosen style: air brush gives a soft eraser. Also E, or turn the pen over.', () => setEraser('erase')));
      k.push(label(COL.c3, 1, 'restore', eraser === 'restore', 'restore: paint back the picture as it was last saved or called up, like rubbing through to it.', () => setEraser('restore')));
      k.push(valueKey('hard', COL.c3, 3));
      k.push(valueKey('density', COL.c3, 2));
    }
    if (mode === 'GRAPHICS') {
      SHAPES.forEach((s, i) => k.push(label(COL.c1, i, s, shape === s && bucket === 'off', ({
        line: 'line: touch to fix one end, move (it stretches), touch again to fix the other end.',
        lines: 'lines: joined lines. Touch twice in the same place to finish.',
        rectangle: 'rectangle: touch two opposite corners.',
        circle: 'circle: touch two opposite corners of the box round it.',
        ellipse: 'ellipse: touch two opposite corners of the box round it.',
      } as Record<Shape, string>)[s], () => { shape = s; shapeA = null; bucket = 'off'; gradA = null; })));
      k.push(label(COL.c2, 4, 'fill', bucket === 'fill', 'fill: touch an area to flood it with the current colour (the paint bucket). The stencil still protects.', () => { bucket = bucket === 'fill' ? 'off' : 'fill'; shapeA = null; }));
      k.push(label(COL.c2, 5, 'key out', bucket === 'keyout', 'key out: touch an area to make it see-through (key off, black). "export key" then leaves it transparent, for logos.', () => { bucket = bucket === 'keyout' ? 'off' : 'keyout'; shapeA = null; }));
      k.push(label(COL.c3, 4, 'grad fill', bucket === 'grad', 'grad fill: touch inside an area where the shade starts, then touch where it ends. It runs from the "from" colour to the current colour.', () => { bucket = bucket === 'grad' ? 'off' : 'grad'; shapeA = null; gradA = null; }));
      k.push({ x: COL.c3, y: 5, w: 22, kind: 'swatch', colour: yccToHex(gradFrom), label: '', help: 'from colour: where the grad fill starts. Touch "from" to take the current colour.' });
      k.push(label(COL.c3 + 24, 5, 'from', false, 'from: the grad fill starts in the current colour (pick the end colour after).', () => { gradFrom = [...brush.colour] as YCC; say(`Grad fill starts in ${colourHex()}. Now pick the end colour.`); }, KW - 24));
      k.push(valueKey('tol', COL.c3, 2));
      k.push(label(COL.c2, 0, 'outline', !filled, 'outline: shapes are drawn with the current brush and size.', () => { filled = false; }));
      k.push(label(COL.c2, 1, 'filled', filled, 'filled: shapes are filled solid in the current colour.', () => { filled = true; }));
      k.push(label(COL.c2, 2, 'straight', straight, 'straight: lines snap to exactly horizontal or vertical.', () => { straight = !straight; }));
      k.push(label(COL.c3, 0, 'use grid', gridOn, 'use grid: every point snaps to the grid.', () => { gridOn = !gridOn; }));
      k.push(valueKey('grid', COL.c3, 1));
    }
    if (mode === 'PASTEUP') {
      k.push(label(COL.c1, 0, 'cut', !cut && !textOn, 'cut: draw round any area of the picture to cut it out. With air brush chosen in PAINTING the edge is soft.', () => { cut = null; textOn = false; typing = null; }));
      k.push(label(COL.c1, 1, 'paste', !!cut && !smear, 'paste: picks up the last cut-out again.', () => { if (lastCut) { cut = { ...lastCut, tacked: false }; markLook(); } else say('Nothing cut yet.'); smear = false; }));
      k.push(label(COL.c1, 2, 'smear', smear, 'smear: drag the cut-out and it leaves copies of itself all along the stroke.', () => { smear = !smear; }));
      k.push(label(COL.c1, 3, 'stick', false, 'stick: makes the cut-out a permanent part of the picture.', stickCut));
      k.push(label(COL.c1, 4, 'to stencil', false, 'to stencil: the cut-out or type on the pen becomes stencil, in its edge style (outline gives hollow letters). Paint then goes only inside it; touch reverse sten to paint round it instead.', cutToStencil));
      k.push({ x: COL.c1, y: 5, w: KW, label: 'text', kind: textOn ? 'field' : 'key', on: textOn, help: 'text: set type. Type in the Text box, then touch end (or Enter).',
        act: () => { textOn = !textOn; typing = textOn ? 'text' : null; if (textOn) { cut = null; } } });
      if (textOn) return k;
      k.push(label(COL.c2, 0, 'flip', !!cut?.flipH, 'flip: mirror the cut-out left to right.', () => { if (cut) cut.flipH = !cut.flipH; }));
      k.push(label(COL.c2, 1, 'tumble', !!cut?.flipV, 'tumble: turn the cut-out upside down.', () => { if (cut) cut.flipV = !cut.flipV; }));
      k.push(label(COL.c2, 2, 'rotate 90', false, 'rotate 90: turn the cut-out a quarter turn.', () => { if (cut) cut.angle = (cut.angle + 90) % 360; }));
      k.push(label(COL.c2, 3, 'original', false, 'original: back to the cut-out as it was cut (size, angle, flips and perspective).', () => { if (cut) Object.assign(cut, { scale: 1, angle: 0, flipH: false, flipV: false, persp: 0 }); }));
      k.push(valueKey('size', COL.c2, 4));
      k.push(valueKey('angle', COL.c2, 5));
      k.push(valueKey('persp', COL.c3, 5));
      k.push(label(COL.c2, 6, 'to layer', false, 'to layer: the cut-out (or type) becomes a new layer you can move, size, warp and mask any time. An app extra; stick, smear and paste still work as on the machine.', cutToLayer));
      EDGES.forEach((e, i) => k.push(label(COL.c3, i, e, edge === e, ({
        outline: 'outline: only the edge is laid down (hollow), in the edge colour.',
        surround: 'surround: an edge of the edge colour all round.',
        solid: 'solid: no edge.',
        shadow: 'shadow: a drop shadow in the edge colour, in the direction of the arrow.',
        emboss: 'emboss: light and dark edges, as if pressed into the paper.',
      } as Record<Edge, string>)[e], () => { edge = e; markLook(); })));
      if (edge !== 'solid') {
        k.push({ x: COL.c4, y: 0, w: 22, kind: 'swatch', colour: edgeColour, label: '', help: 'the edge colour.' });
        k.push(label(COL.c4 + 24, 0, 'edge colour', false, 'edge colour: touch to take the current colour from the palette.', () => { edgeColour = colourHex(); markLook(); }, KW - 24));
        if (edge === 'shadow') k.push(label(COL.c4 + 24, 1, `direction ${DIRS[edgeDir]}`, false, 'shadow direction: touch to turn it.', () => { edgeDir = (edgeDir + 1) % 8; markLook(); }, KW - 24));
        k.push(valueKey('edge', COL.c4, 2, 78));
      }
    }
    if (mode === 'ANIMATION') {
      ensureFrames();
      k.push(label(COL.c1, 0, 'next', false, 'next: go to the next frame (a new frame is made from this one at the end).', () => goFrame(frame + 1, true)));
      k.push(label(COL.c1, 1, 'back', false, 'back: the frame before.', () => goFrame(frame - 1)));
      k.push(label(COL.c1, 2, 'first', false, 'first: frame 1.', () => goFrame(0)));
      k.push(label(COL.c1, 3, 'last', false, 'last: the last frame.', () => goFrame(frames.length - 1)));
      k.push(valueKey('goto', COL.c1, 4));
      k.push({ x: COL.c1, y: 5, w: KW, kind: 'field', label: `${frame + 1} of ${frames.length}`, help: `frames in the store: ${frames.length} (at most ${MAX_FRAMES}, 12 seconds).` });
      k.push(label(COL.c2, 0, 'copy', false, 'copy: put a copy of this frame after it and go to it (for drawing the next step of a move).', () => insertFrame(true)));
      k.push(label(COL.c2, 1, 'blank', false, 'blank: put a black frame after this one.', () => insertFrame(false)));
      k.push(label(COL.c2, 2, 'delete', false, 'delete: remove this frame.', deleteFrame));
      k.push(label(COL.c2, 3, ghost === 'off' ? 'ghost' : 'ghost ' + ghost, ghost !== 'off',
        'ghost (onion skin): touch to step through off, back (the frame before), next (the frame after) and both. Only on the monitor, never in exports.',
        () => { ghost = GHOSTS[(GHOSTS.indexOf(ghost) + 1) % GHOSTS.length]; say(ghost === 'off' ? 'Ghost off.' : `Ghost: ${ghost === 'both' ? 'the frames before and after' : ghost === 'back' ? 'the frame before' : 'the frame after'}.`); }));
      k.push(valueKey('ghost', COL.c2, 5));
      k.push(label(COL.c3, 3, 'ghost tint', ghostTint, 'ghost tint: the frame before shows reddish and the frame after greenish, so you can tell them apart (screen only).', () => { ghostTint = !ghostTint; }));
      k.push(label(COL.c2, 4, 'flick', flick, 'flick: hold the pen on it to see the frame before; let go to come back (the animator\'s flip).', () => { flick = false; }));
      k.push(label(COL.c3, 0, playing ? 'stop' : 'play', playing, 'play: run the frames at 25 a second (PAL), each shown for "repeat" frames.', () => { playing = !playing; playAt = performance.now(); if (!playing) goFrame(frame); }));
      k.push(valueKey('repeat', COL.c3, 1));
      k.push(label(COL.c3, 2, 'loop', loop, 'loop: play round and round.', () => { loop = !loop; }));
      k.push(label(COL.c3, 4, 'export seq', false, 'export seq: every frame as a 1536 x 1152 PNG, plus the timing file, in one .zip.', () => exportSeq(false)));
      k.push(label(COL.c3, 5, 'export key', false, 'export key: the same, see-through wherever the key is off.', () => exportSeq(true)));
      k.push(label(COL.c4, 0, 'from', !!moveFrom, 'move, from: with a cut-out on the pen, put it where the move starts (size and angle too), then touch from.', () => setMove('from')));
      k.push(label(COL.c4, 1, 'to', !!moveTo, 'move, to: put the cut-out where the move ends, then touch to.', () => setMove('to')));
      k.push(valueKey('mframes', COL.c4, 2));
      k.push(label(COL.c4, 5, 'erase', eraser === 'erase', 'erase: rub out back to black, key off. Also E, or turn the pen over.', () => setEraser('erase')));
      k.push(label(COL.c4, 4, 'to edit', false, 'to edit: every frame (the frame store\'s own 720 x 576, keyed) into the EDIT tab, on GRAPHICS at the playhead, with this repeat and loop.', () => sendToEdit(true)));
      k.push(label(COL.c4, 3, 'do move', false, 'do move: sticks the cut-out into this frame and the ones after, sliding from "from" to "to".', doMove));
    }
    if (mode === 'LIBRARY') {
      k.push(label(COL.c1, 0, 'find', browse, 'find: browse the library, 12 pictures at a time. Touch one to call it up.', () => { browse = !browse; deleteArmed = false; if (browse) void refreshList(); }));
      k.push(label(COL.c1, 1, 'save', typing === 'title', 'save: type a title, then touch end.', () => { typing = typing === 'title' ? null : 'title'; text = ''; }));
      k.push(label(COL.c1, 2, 'delete', deleteArmed, 'delete: touch it, then touch the picture to remove from the library.', () => { deleteArmed = !deleteArmed; browse = true; void refreshList(); }));
      k.push(label(COL.c1, 3, 'new pic', false, 'new pic: a clean black picture with no key and no layers (undo brings it all back).', () => { snap('New picture'); store.fill(hexToYcc('#000000'), 0); restore = store.clone(); layers = []; picAt = 0; sel = null; picked.clear(); dirty = true; }));
      if (browse) {
        k.push(label(COL.c1, 4, 'down', false, 'down: the next 12 pictures.', () => { if ((browsePage + 1) * 12 < entries.length) browsePage++; }));
        k.push(label(COL.c1, 5, 'up', false, 'up: the previous 12 pictures.', () => { if (browsePage > 0) browsePage--; }));
      }
      k.push(label(COL.c2, 0, 'video in', false, 'video in: grab a still from a picture file (PNG or JPEG), as if frozen from a live input.', importPicture));
      k.push(label(COL.c2, 1, 'export', false, 'export: 1536 x 1152 PNG for the game, full frame.', () => exportPng('full')));
      k.push(label(COL.c2, 2, 'export key', false, 'export key: 1536 x 1152 PNG, see-through wherever the key is off.', () => exportPng('key')));
      k.push(label(COL.c2, 3, 'export 720', false, 'export 720: the frame store itself, 720 x 576 (pixels not square).', () => exportPng('native')));
      k.push(label(COL.c3, 0, 'save file', false, 'save file: the picture and all its layers as one file on your computer (.mfpaint), to open again later or on another PC. Exports are still flat PNGs.', saveProject));
      k.push(label(COL.c3, 1, 'open file', false, 'open file: a .mfpaint file saved before, with its layers still editable.', openProject));
      k.push(label(COL.c2, 4, 'to edit', false, 'to edit: this picture (the frame store\'s own 720 x 576, keyed) into the EDIT tab, on GRAPHICS at the playhead. Where the key is off the programme shows through.', () => sendToEdit(false)));
      if (typing === 'title') return k;
    }
    return k;
  }

  function stencilKeys(): Key[] {
    const k = (x: number, r: number, l: string, on: boolean, help: string, act: () => void, w = RW): Key => ({ x, y: r, w, label: l, on, help, act });
    return [
      k(COL.r1, 0, 'DRAW STEN', drawSten, 'DRAW STEN: paint the stencil with any brush. Painted areas show red when display sten is on.', () => { drawSten = !drawSten; if (drawSten) { stenShow = true; mode = 'PAINTING'; } }),
      k(COL.r2, 0, 'USE STENCIL', stenOn, 'USE STENCIL: paint cannot reach the stencilled areas.', () => { stenOn = !stenOn; }),
      k(COL.r1, 1, 'clear sten', false, 'clear sten: rub the whole stencil out.', () => { snap('Cleared the stencil'); sten.fill(0); dirty = true; }),
      k(COL.r2, 1, 'display sten', stenShow, 'display sten: show the stencil as a red tint.', () => { stenShow = !stenShow; }),
      k(COL.r1, 2, 'undo', false, 'undo: take back the last thing done (also Ctrl+Z).', doUndo),
      k(COL.r2, 3, 'redo', false, 'redo: put back what undo took away (also Ctrl+Shift+Z or Ctrl+Y).', doRedo),
      k(COL.r2, 2, 'reverse sten', stenRev, 'reverse sten: protect everything except the stencilled areas.', () => { stenRev = !stenRev; }),
      k(COL.r1, 3, 'wipe pic', false, 'wipe pic: fill the whole picture with the current colour (stencil still protects).', () => {
        snap('Wiped the picture'); store.blend(0, 0, PW - 1, PH - 1, brush.colour, 'paint', 0, (x, y) => protect(x, y)); dirty = true;
      }),
      k(COL.r1, 4, 'restore pic', false, 'restore pic: back to the picture as it was last saved or called up.', () => { snap('Restored the picture'); store.copyFrom(restore); dirty = true; }),
    ];
  }

  function typeChar(ch: string) {
    if (typing === 'title') { if (text.length < 30) text += ch; }
    else { text += ch; markLook(); }
    dirty = true;
  }
  async function endTyping() {
    if (typing === 'title') {
      const t = text.trim() || 'untitled';
      const all = await Lib.list();
      if (all.length >= Lib.LIBRARY_SIZE) { say(`The library is full (${Lib.LIBRARY_SIZE} pictures). Delete one first.`); return; }
      await Lib.save(t, store, thumbnail(), layers.map(Ly.pack), picAt);   // layers kept separate, so they stay editable
      restore = store.clone(); typing = null; text = ''; say(`Saved "${t}".`); dirty = true;
      return;
    }
    await loadFonts();
    const m = setText(text, ts);
    if (!m) return say('Type something first.');
    cut = { src: m, mask: m, fill: colourHex(), x: hover?.x ?? PW / 2, y: hover?.y ?? PH / 3, scale: 1, angle: 0, flipH: false, flipV: false, tacked: false };
    lastCut = cut; textOn = false; typing = null; markLook();
    say('Move the type with the pen, touch to tack it down, then touch stick.');
  }

  /** the cut-out as it sits now, made into a layer (its own pixels kept at their size, square pixels) */
  function cutToLayer() {
    if (!cut) return say('Nothing on the pen: cut something out or set some text first.');
    const placed = place(cut, cutLook()), d = placed.getContext('2d')!.getImageData(0, 0, PW, PH).data;
    let x0 = PW, y0 = PH, x1 = -1, y1 = -1;
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) if (d[(y * PW + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return say('The cut-out is off the picture.');
    const w = x1 - x0 + 1, h = y1 - y0 + 1, src = canvas(Math.max(1, Math.round(w * PA)), h);
    const sg = src.getContext('2d')!; sg.imageSmoothingQuality = 'high'; sg.drawImage(placed, x0, y0, w, h, 0, 0, src.width, h);
    const L = Ly.newLayer('image', src, uniqueName('Cut-out'));
    Ly.setCorners(L, [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: x0 + w, y: y0 + h }, { x: x0, y: y0 + h }]);
    lastCut = { ...cut, tacked: false }; cut = null;
    addLayer(L); say('The cut-out is now a layer: drag it, size it, warp it. "paste" still brings the cut-out back to stamp with.');
  }
  function stickCut() {
    if (!cut) return say('Nothing to stick: cut something out or set some text first.');
    snap('Stuck the cut-out down');
    const placed = place(cut, cutLook());
    store.stick(placed.getContext('2d')!.getImageData(0, 0, PW, PH).data, protect);
    lastCut = { ...cut, tacked: false }; cut = null; dirty = true; say('Stuck down.');
  }

  // The cut-out's shape (with its edge style: outline = the ring only) added into the stencil, as the machine's
  // "any cut-out shape" stencil (hardware-spec section 3). Soft edges stay soft. The picture is not touched.
  function cutToStencil() {
    if (!cut) return say('Nothing on the pen: cut something out or set some text first.');
    snap();
    const a = place(cut, cutLook()).getContext('2d')!.getImageData(0, 0, PW, PH).data;
    for (let i = 0; i < sten.length; i++) { const v = a[i * 4 + 3]; if (v > sten[i]) sten[i] = v; }
    lastCut = { ...cut, tacked: false }; cut = null;
    stenOn = true; stenRev = true; stenShow = true; drawSten = false; mode = 'PAINTING';
    dirty = true;
    say('Stencil made. Paint now goes only inside it (red shows where). reverse sten paints round it instead; clear sten rubs it out.');
  }

  function cutLook() {
    if (!cut) return canvas(1, 1);
    if (lookDirty || !look) {
      if (cut.fill && cut.mask === cut.src && textOn === false && cut.fill) {
        const m = setText(text || '', ts);   // re-set type if height / kern / font changed since
        if (m && text) { cut.mask = cut.src = m; }
      }
      look = styled(cut.mask, cut.fill, edge, edgeColour, edgeSize, edgeDir);
      lookDirty = false;
    }
    return look;
  }

  // ---------- animation ----------
  function ensureFrames() { if (!frames.length) frames.push(store.clone()); }
  function goFrame(n: number, grow = false) {
    ensureFrames();
    if (grow && n >= frames.length) {
      if (frames.length >= MAX_FRAMES) return say(`The store holds ${MAX_FRAMES} frames (12 seconds).`);
      frames[frame].copyFrom(store); frames.push(store.clone());
    }
    n = Math.max(0, Math.min(frames.length - 1, n));
    frames[frame].copyFrom(store);
    frameHist.set(frames[frame], hist.stash());
    frame = n; store.copyFrom(frames[frame]);
    hist.unstash(frameHist.get(frames[frame]));
    dirty = true;
  }
  function insertFrame(copy: boolean) {
    ensureFrames();
    if (frames.length >= MAX_FRAMES) return say(`The store holds ${MAX_FRAMES} frames (12 seconds).`);
    frames[frame].copyFrom(store);
    const f = copy ? store.clone() : new Store(); if (!copy) f.fill(hexToYcc('#000000'), 0);
    frames.splice(frame + 1, 0, f); goFrame(frame + 1);
  }
  function deleteFrame() {
    ensureFrames();
    if (frames.length === 1) { snap(); store.fill(hexToYcc('#000000'), 0); dirty = true; return; }
    frames.splice(frame, 1); frame = Math.min(frame, frames.length - 1); store.copyFrom(frames[frame]); hist.clear(); dirty = true;
  }
  function setMove(which: 'from' | 'to') {
    if (!cut) return say('Cut something out (PASTEUP) or set some text first, so there is a cut-out on the pen.');
    const k = { x: cut.x, y: cut.y, scale: cut.scale, angle: cut.angle };
    if (which === 'from') moveFrom = k; else moveTo = k;
    say(`Move ${which} set.`);
  }
  function doMove() {
    const A = moveFrom, B = moveTo;
    if (!cut || !A || !B) return say('Set from and to first, with the cut-out on the pen.');
    ensureFrames(); frames[frame].copyFrom(store);
    const start = frame, need = start + moveFrames;
    if (need > MAX_FRAMES) return say(`That runs past ${MAX_FRAMES} frames.`);
    const bg = frames[frames.length - 1];
    while (frames.length < need) frames.push(bg.clone());
    const keep = { x: cut.x, y: cut.y, scale: cut.scale, angle: cut.angle };
    for (let i = 0; i < moveFrames; i++) {
      const t = moveFrames === 1 ? 0 : i / (moveFrames - 1);
      Object.assign(cut, { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t,
        scale: A.scale + (B.scale - A.scale) * t, angle: A.angle + (B.angle - A.angle) * t });
      frames[start + i].stick(place(cut, cutLook()).getContext('2d')!.getImageData(0, 0, PW, PH).data, protect);
    }
    Object.assign(cut, keep);
    store.copyFrom(frames[frame]); hist.clear(); dirty = true;
    say(`Moved over ${moveFrames} frames (${(moveFrames / 25).toFixed(2)} s).`);
  }
  async function exportSeq(keyed: boolean) {
    ensureFrames(); frames[frame].copyFrom(store);
    say(`Exporting ${frames.length} frames...`);
    const files: { name: string; data: Uint8Array }[] = [];
    const base = `anim_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
    for (let i = 0; i < frames.length; i++) {
      const src = new ImageData(PW, PH); flat(frames[i]).toRGBA(src.data, keyed);
      if (!keyed) for (let j = 3; j < src.data.length; j += 4) src.data[j] = 255;
      const b = await pngBlob(bilinear(src, 1536, 1152));
      files.push({ name: `${base}_${String(i).padStart(3, '0')}.png`, data: new Uint8Array(await b.arrayBuffer()) });
    }
    const side = { fps: 25 / repeat, frames: frames.length, loopFrom: 0, machine: 'paintbox', palFps: 25, repeat, loop };
    files.push({ name: `${base}.json`, data: new TextEncoder().encode(JSON.stringify(side, null, 1)) });
    download(zip(files), base + '.zip');
    say(`Exported ${frames.length} frames as ${base}.zip.`);
  }

  // ---------- project files: the frame store and its layers in one file (app extra, 3 Dec 2026) ----------
  function saveProject() {
    const b64 = (a: Uint8Array) => { let s2 = ''; for (let i = 0; i < a.length; i += 0x8000) s2 += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s2); };
    const data = { format: 'molkefkic-paint', version: 1, store: { Y: b64(store.Y), Cb: b64(store.Cb), Cr: b64(store.Cr), K: b64(store.K) }, layers: layers.map(Ly.pack), pictureAt: picAt };
    const name = `paint_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.mfpaint`;
    download(new Blob([JSON.stringify(data)], { type: 'application/json' }), name);
    say(`Saved ${name} with ${layers.length} layer${layers.length === 1 ? '' : 's'}.`);
  }
  function openProject() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.mfpaint,application/json';
    inp.onchange = async () => {
      const f = inp.files?.[0]; if (!f) return;
      try {
        const d = JSON.parse(await f.text());
        if (d.format !== 'molkefkic-paint') return say('That isn\'t a PAINT file (.mfpaint).');
        const un = (s2: string) => Uint8Array.from(atob(s2), (c) => c.charCodeAt(0));
        snap(`Opened ${f.name}`);
        store.Y.set(un(d.store.Y)); store.Cb.set(un(d.store.Cb)); store.Cr.set(un(d.store.Cr)); store.K.set(un(d.store.K)); restore = store.clone();
        layers = await Promise.all((d.layers ?? []).map(Ly.unpack)); picAt = clampAt(d.pictureAt); sel = null; picked.clear(); dirty = true; syncPanels(true);
        say(`Opened ${f.name} with ${layers.length} layer${layers.length === 1 ? '' : 's'}.`);
      } catch { say('Couldn\'t read that file.'); }
    };
    inp.click();
  }

  // ---------- library ----------
  async function refreshList() { entries = await Lib.list(); browsePage = Math.min(browsePage, Math.max(0, Math.ceil(entries.length / 12) - 1)); dirty = true; }
  function thumbnail() {
    flat().toRGBA(picImg.data); pg.putImageData(picImg, 0, 0);
    const c = canvas(160, 120); c.getContext('2d')!.drawImage(picCanvas, 0, 0, 160, 120); dirty = true;
    return c.toDataURL('image/png');
  }
  const thumbs = new Map<number, HTMLImageElement>();
  function thumbImg(e: Lib.Entry) {
    let im = thumbs.get(e.id!);
    if (!im) { im = new Image(); im.onload = () => { dirty = true; }; im.src = e.thumb; thumbs.set(e.id!, im); }
    return im;
  }
  function browseCell(i: number) { const c = i % 4, r = Math.floor(i / 4); return { x: 12 + c * 176, y: 14 + r * 134, w: 168, h: 126 }; }

  function importPicture() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg';
    inp.onchange = async () => {
      const f = inp.files?.[0]; if (!f) return;
      const im = new Image(); im.src = URL.createObjectURL(f); await im.decode();
      // fill the 4:3 frame as a camera would (centre crop), then sample it on the 720 grid
      const c = canvas(PW, PH), cg = c.getContext('2d')!;
      const sw = im.width, sh = im.height, want = 4 / 3;
      let cw = sw, ch = sh; if (sw / sh > want) cw = sh * want; else ch = sw / want;
      cg.imageSmoothingQuality = 'high';
      cg.drawImage(im, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, PW, PH);
      snap('Loaded a picture'); store.loadRGBA(cg.getImageData(0, 0, PW, PH).data); restore = store.clone(); dirty = true;
      say(`Grabbed ${f.name}.`);
    };
    inp.click();
  }

  /** "to edit": the frame store's own pictures (720 x 576, key as alpha) handed to the EDIT tab, one sample each on the
   *  Rec. 601 grid, so nothing is resampled on the way. */
  async function sendToEdit(seq: boolean) {
    if (seq) { ensureFrames(); frames[frame].copyFrom(store); }
    const list = seq ? frames.map((f) => flat(f)) : [flat()];
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const files: { name: string; data: Uint8Array }[] = [];
    say(`Sending ${list.length} frame${list.length > 1 ? 's' : ''} to the edit...`);
    for (let i = 0; i < list.length; i++) {
      const src = new ImageData(PW, PH); list[i].toRGBA(src.data, true);
      files.push({ name: `paint_${String(i).padStart(3, '0')}.png`, data: new Uint8Array(await (await pngBlob(src)).arrayBuffer()) });
    }
    try {
      const msg = await addToEdit({ kind: 'paint', name: `${seq ? 'anim' : 'paint'}_${stamp}`, files,
        frames: seq ? list.length * repeat : 0, repeat: seq ? repeat : 1, loop: seq ? loop : false });
      say(msg.charAt(0) + msg.slice(1).toLowerCase() + '.');
    } catch (e) { say(`Couldn't add it to the edit: ${(e as Error).message}`, true); }
  }

  /** MolkeFKIC, 3 Dec 2026: hand the layers on as separate layers you can still change there.
   *  EDIT: the picture at the bottom, then each layer on its own picture layer with its own pixels and shape.
   *  CAPTION: each layer as a logo layer (the caption machine turns it into its eight colour keys). */
  async function sendLayers(to: 'edit' | 'caption') {
    const list = layers.filter((l) => l.visible && l.opacity > 0);
    if (!list.length) return say('No layers showing to send. Use "to edit" in LIBRARY to send the picture on its own.');
    const go = (tab: string) => (window as unknown as { fkicGo?: (m: string) => void }).fkicGo?.(tab);
    if (to === 'caption') {
      try {
        let last = '';
        for (const L of list) { const im = Ly.inFrame(L, layers); last = addToCaption({ name: L.name, data: im.data, width: PW, height: PH }); }
        say(list.length > 1 ? `Sent ${list.length} layers to CAPTION as logo layers.` : last); go('caption');
      } catch (e) { say(`Open the CAPTION tab once, then send again (${(e as Error).message}).`, true); }
      return;
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'), group = `paint_${stamp}`, count = list.length + 1;
    const png = async (im: ImageData) => new Uint8Array(await (await pngBlob(im)).arrayBuffer());
    say(`Sending the picture and ${list.length} layer${list.length > 1 ? 's' : ''} to the edit...`);
    try {
      const pic = new ImageData(PW, PH); store.toRGBA(pic.data, true);
      await addToEdit({ kind: 'paint', name: 'Picture', files: [{ name: 'picture.png', data: await png(pic) }], stack: { group, index: 0, count } });
      for (let i = 0; i < list.length; i++) {
        const L = list[i];
        await addToEdit({ kind: 'paint', name: L.name, files: [{ name: `layer_${i + 1}.png`, data: await png(Ly.ownPicture(L)) }], stack: { group, index: i + 1, count },
          place: { pts: L.pts.map((q) => ({ ...q })), warped: L.warped, crop: { ...L.crop }, opacity: L.opacity / 100, visible: true } });
      }
      say(`Sent the picture and ${list.length} layer${list.length > 1 ? 's' : ''} to EDIT, each on its own picture layer you can still move and shape.`); go('edit');
    } catch (e) { say(`Couldn't send them to the edit: ${(e as Error).message}`, true); }
  }

  async function exportPng(kind: 'full' | 'key' | 'native') {
    const src = new ImageData(PW, PH); flat().toRGBA(src.data, kind !== 'full');
    if (kind !== 'key') for (let i = 3; i < src.data.length; i += 4) src.data[i] = 255;
    const cut0 = cropArea(src);
    const out = kind === 'native' ? cut0 : bilinear(cut0, Math.round(cut0.width * 1536 / PW), cut0.height * 2);
    const name = `paint_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}${kind === 'native' ? '_720' : kind === 'key' ? '_key' : ''}.png`;
    download(await pngBlob(out), name);
    say(`Exported ${name}.`);
  }

  // ---------- drawing the monitor ----------
  const view = () => {
    const w = PW / zoom, h = PH / zoom;
    const x0 = Math.max(0, Math.min(PW - w, zc.x - w / 2)), y0 = Math.max(0, Math.min(PH - h, zc.y - h / 2));
    return { x0, y0, w, h };
  };
  const toCanvas = (p: Pt) => { const v = view(); return { x: (p.x - v.x0) * zoom * SX, y: (p.y - v.y0) * zoom * SY }; };

  const overC = canvas(PW, PH), baseC = canvas(DW, DH), topC = canvas(DW, DH);
  let picVer = 0, baseKey = '', topKey = '', stackKey = '', lastQ: ImageSmoothingQuality = 'high';
  /** several layers pressed into one see-through picture, made again only when one of them changes */
  function stack(c: HTMLCanvasElement, xs: { l: Ly.Layer; k: { c: HTMLCanvasElement; key: string } }[]) {
    const key = xs.map((x) => `${x.k.key}.${x.l.opacity}`).join(',');
    if (stackKey !== key) {
      stackKey = key;
      const sg = c.getContext('2d')!; sg.clearRect(0, 0, PW, PH);
      for (const x of xs) { sg.globalAlpha = x.l.opacity / 100; sg.drawImage(x.k.c, 0, 0); }
      sg.globalAlpha = 1;
    }
    return key;
  }
  let shown = -1, viewDirty = false, picExact = false, settleTimer = 0, lastInput = 0, pointerIsDown = false;
  const frameMs: number[] = [];
  /** still working (pen down, or moved in the last moment): show layers the fast way */
  const busy = () => pointerIsDown || performance.now() - lastInput < 250;
  function render() {
    if (playing && frames.length) {
      const n = Math.floor((performance.now() - playAt) / (40 * repeat));
      const f = loop ? n % frames.length : Math.min(n, frames.length - 1);
      if (f !== shown) { shown = f; dirty = true; }
      if (!loop && n >= frames.length) playing = false;
    }
    // While you work, layers are drawn straight over the picture (fast). A moment after you stop, the screen shows
    // the exact result instead: every layer pressed into the 4:2:2 frame store, as it will export.
    const showing = playing && frames.length ? frames[Math.max(0, shown)] : flick && frame > 0 ? frames[frame - 1] : store;
    // layers sit over every frame, also while an animation plays (shown the quick way then; exports press them in)
    const lay = anyLayers() && !(mode === 'LIBRARY' && browse);
    const exact = lay && showing === store && !busy();
    const q: ImageSmoothingQuality = busy() ? 'low' : 'high';   // the screen is smoothed the quick way while you work
    if (q === 'low' && !settleTimer) settleTimer = window.setTimeout(() => { settleTimer = 0; viewDirty = true; }, 60);
    if (!dirty && !viewDirty && picExact === exact && q === lastQ) return;
    lastQ = q;
    const t0 = performance.now();
    if (dirty || picExact !== exact) {
      (exact ? flat() : showing).toRGBA(picImg.data, lay && !exact && underOn());   // layers under the picture: its key is the see-through
      if (mode === 'ANIMATION' && ghost !== 'off' && !playing && !flick) drawGhosts();
      if (stenShow) for (let i = 0; i < PW * PH; i++) {
        const a = sten[i] / 255 * 0.5; if (!a) continue;
        const k = i * 4; picImg.data[k] += (255 - picImg.data[k]) * a; picImg.data[k + 1] *= 1 - a; picImg.data[k + 2] *= 1 - a;
      }
      pg.putImageData(palSetting() ? palLook(picImg) : picImg, 0, 0);
      picExact = exact; picVer++;
    }
    dirty = false; viewDirty = false;
    const v = view(), smooth = zoom < 2;   // zoomed in: see the stored pixels (screen only)
    const vk = `${v.x0},${v.y0},${zoom},${q}`;
    const scaled = (to: CanvasRenderingContext2D, c: CanvasImageSource) => {
      to.imageSmoothingEnabled = smooth; to.imageSmoothingQuality = q; to.drawImage(c, v.x0, v.y0, v.w, v.h, 0, 0, DW, DH);
    };
    // While working, the picture and the layers under the chosen one are kept as one ready screen picture, and the
    // layers over it as another, so each frame only the layer being changed is drawn again, however many there are.
    // With layers under the picture the stack is: those layers, the picture (its key as see-through), the rest.
    const PIC = { opacity: 100, blend: 'normal' } as Ly.Layer, pin = lay && !exact && underOn();
    const zs: Ly.Layer[] = pin ? [...layers.slice(0, picAt), PIC, ...layers.slice(picAt)] : layers;
    const at = lay && !exact && sel !== null ? zs.findIndex((l) => l.id === sel) : -1;
    const lo = lay && !exact && at >= 0 ? zs.slice(0, at) : [], hi = lay && !exact ? (at < 0 ? zs : zs.slice(at + 1)) : [];
    const looks = (list: Ly.Layer[]) => list.map((l) => ({ l, k: l === PIC ? { c: picCanvas, key: `pic${picVer}` } : Ly.look(l, layers, true) })).filter((x) => x.k) as { l: Ly.Layer; k: { c: HTMLCanvasElement; key: string } }[];
    const keyOf = (xs: { l: Ly.Layer; k: { key: string } }[]) => xs.map((x) => `${x.k.key}.${x.l.opacity}.${x.l.blend}`).join(',');
    const loL = looks(lo), bk = `${picVer}|${pin ? 'u' : ''}|${keyOf(loL)}|${vk}`;
    if (bk !== baseKey) {
      baseKey = bk; const bg = baseC.getContext('2d')!;
      if (pin) { bg.fillStyle = '#000'; bg.fillRect(0, 0, DW, DH); } else scaled(bg, picCanvas);   // the empty store is black
      for (const x of loL) { bg.globalAlpha = x.l.opacity / 100; bg.globalCompositeOperation = Ly.OPS[x.l.blend]; scaled(bg, x.k.c); }
      bg.globalAlpha = 1; bg.globalCompositeOperation = 'source-over';
    }
    g.drawImage(baseC, 0, 0);
    const L = at >= 0 ? zs[at] : null, Lk = L ? Ly.look(L, layers, true) : null;
    g.imageSmoothingEnabled = smooth; g.imageSmoothingQuality = q;
    const put = (c: CanvasImageSource, a: number, op: GlobalCompositeOperation) => {
      g.globalAlpha = a; g.globalCompositeOperation = op; g.drawImage(c, v.x0, v.y0, v.w, v.h, 0, 0, DW, DH); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    };
    if (L && Lk) put(Lk.c, L.opacity / 100, Ly.OPS[L.blend]);
    if (L && ghostOn) { const gh = Ly.ghost(L); if (gh) put(gh, 0.3, 'source-over'); }   // what its mask hides, faintly (screen only)
    const hiL = looks(hi);
    if (hiL.length && hiL.every((x) => x.l.blend === 'normal')) {
      const ok = stack(overC, hiL);
      if (`${ok}|${vk}` !== topKey) { topKey = `${ok}|${vk}`; const tg = topC.getContext('2d')!; tg.clearRect(0, 0, DW, DH); scaled(tg, overC); }
      g.drawImage(topC, 0, 0);
    } else for (const x of hiL) put(x.k.c, x.l.opacity / 100, Ly.OPS[x.l.blend]);   // layers that mix with what is under them
    if (L && ltool === 'paint' && lpaint === 'mask' && mode === 'PAINTING') {   // on a mask: the picture's edge glows
      g.save(); g.strokeStyle = 'rgba(255,40,40,.85)'; g.lineWidth = 10; g.strokeRect(5, 5, DW - 10, DH - 10); g.restore();
    }
    g.imageSmoothingEnabled = smooth; g.imageSmoothingQuality = 'high';

    g.save();
    g.scale(SX * zoom, SY * zoom); g.translate(-v.x0, -v.y0);
    if (cut && !(textOn)) g.drawImage(place(cut, cutLook()), 0, 0);
    if (textOn && text) {
      const m = setText(text, ts);
      if (m) { const s = styled(m, colourHex(), edge, edgeColour, edgeSize, edgeDir); g.drawImage(s, 30, 40); }
    }
    if (lasso && lasso.length > 1) {
      g.strokeStyle = C.cursor; g.lineWidth = 1.2 / zoom; g.setLineDash([4 / zoom, 3 / zoom]);
      g.beginPath(); lasso.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke(); g.setLineDash([]);
    }
    if (mode === 'GRAPHICS' && gradA && hover) {
      g.strokeStyle = C.cursor; g.lineWidth = 1.2 / zoom; g.setLineDash([4 / zoom, 3 / zoom]);
      g.beginPath(); g.moveTo(gradA.p.x, gradA.p.y); g.lineTo(hover.x, hover.y); g.stroke(); g.setLineDash([]);
    }
    if (mode === 'GRAPHICS' && shapeA && hover) {
      const b = constrain(hover, shapeA, gridOn ? gridSize : 0, straight);
      const pts = outline(shape, shapeA, b);
      g.strokeStyle = colourHex(); g.lineWidth = filled ? 1 : brush.size; g.lineCap = 'round'; g.lineJoin = 'round';
      g.save(); g.scale(1 / PA, 1);
      g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x * PA, p.y) : g.moveTo(p.x * PA, p.y)));
      if (filled) { g.fillStyle = colourHex(); g.fill(); } else g.stroke();
      g.restore();
    }
    g.restore();

    if (mode === 'GRAPHICS' && gridOn) {
      g.fillStyle = 'rgba(255,255,255,.35)';
      for (let y = 0; y < PH; y += gridSize) for (let x = 0; x < PW; x += gridSize / PA) { const c = toCanvas({ x, y }); g.fillRect(c.x - 1, c.y - 1, 2, 2); }
    }
    if (traceImg && traceOn && traceImg.complete) {      // the tracing picture: fitted into the frame, see-through, screen only
      const iw = traceImg.naturalWidth, ih = traceImg.naturalHeight, s = Math.min(PW * PA / iw, PH / ih);
      const w = iw * s / PA, h = ih * s;
      const a = toCanvas({ x: (PW - w) / 2, y: (PH - h) / 2 }), b2 = toCanvas({ x: (PW + w) / 2, y: (PH + h) / 2 });
      g.save(); g.globalAlpha = traceOpacity / 100; g.drawImage(traceImg, a.x, a.y, b2.x - a.x, b2.y - a.y); g.restore();
    }
    if (safeOn) {                                          // safe areas (screen only)
      const sa = S.safeArea as { action: number; title: number };
      ([[sa.action, 'rgba(255,230,0,.8)'], [sa.title, 'rgba(0,255,255,.8)']] as [number, string][]).forEach(([pc, col]) => {
        const mx = PW * (100 - pc) / 200, my = PH * (100 - pc) / 200;
        const a = toCanvas({ x: mx, y: my }), b2 = toCanvas({ x: PW - mx, y: PH - my });
        g.save(); g.strokeStyle = col; g.lineWidth = 2; g.setLineDash([12, 8]); g.strokeRect(a.x, a.y, b2.x - a.x, b2.y - a.y); g.restore();
      });
    }
    if (crossOn) {
      const c = toCanvas({ x: PW / 2, y: PH / 2 });
      g.save(); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2; g.beginPath(); g.moveTo(c.x - 40, c.y); g.lineTo(c.x + 40, c.y); g.moveTo(c.x, c.y - 40); g.lineTo(c.x, c.y + 40); g.stroke(); g.restore();
    }
    if (browse && mode === 'LIBRARY') drawBrowse();
    drawArea();
    drawSelection();
    drawHandles();
    if (hover) drawCursor(hover);
    showHelp();
    syncPanels();
    frameMs.push(performance.now() - t0); if (frameMs.length > 240) frameMs.shift();
  }

  // onion skin: blend the frame before and/or after over the monitor picture (screen only)
  const ghostBuf = new Uint8ClampedArray(PW * PH * 4);
  function drawGhosts() {
    const list: { f: Store; tint: [number, number, number] }[] = [];
    if ((ghost === 'back' || ghost === 'both') && frame > 0) list.push({ f: frames[frame - 1], tint: [1, 0.55, 0.55] });
    if ((ghost === 'next' || ghost === 'both') && frame < frames.length - 1) list.push({ f: frames[frame + 1], tint: [0.55, 1, 0.65] });
    const a = ghostPct / 100, d = picImg.data, K = store.K;
    // ghosts sit behind what is drawn on this frame (where its key is on); a frame keyed all over (a grabbed photo)
    // has nothing "behind", so then they lie over it instead
    let under = false;
    for (let i = 0; i < K.length; i++) if (K[i] < 255) { under = true; break; }
    for (const { f, tint } of list) {
      f.toRGBA(ghostBuf);
      const t = ghostTint ? tint : [1, 1, 1];
      for (let i = 0, p = 0; i < ghostBuf.length; i += 4, p++) {
        const w = under ? a * (1 - K[p] / 255) : a;
        if (w <= 0) continue;
        for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * (1 - w) + ghostBuf[i + c] * t[c] * w;
      }
    }
  }

  function drawBrowse() {
    g.fillStyle = '#2b2c28'; g.fillRect(0, 0, DW, DH);
    const items = entries.slice(browsePage * 12, browsePage * 12 + 12);
    g.font = `500 ${12 * SY}px Arial, "Liberation Sans", sans-serif`; g.textBaseline = 'top';
    items.forEach((e, i) => {
      const c = browseCell(i);
      const im = thumbImg(e);
      g.fillStyle = '#000'; g.fillRect(c.x * SX, c.y * SY, c.w * SX, (c.h - 22) * SY);
      if (im.complete) g.drawImage(im, c.x * SX, c.y * SY, c.w * SX, (c.h - 22) * SY);
      g.fillStyle = C.key; g.fillRect(c.x * SX, (c.y + c.h - 20) * SY, c.w * SX, 18 * SY);
      g.fillStyle = C.text; g.fillText(e.title.slice(0, 22), (c.x + 4) * SX, (c.y + c.h - 17) * SY);
    });
    g.fillStyle = C.key;
    if (!items.length) g.fillText('The library is empty. Touch save to add the picture on screen.', 20 * SX, 20 * SY);
    g.fillText(`${entries.length} of ${Lib.LIBRARY_SIZE}${deleteArmed ? '   DELETE: touch a picture to remove it' : ''}`, 20 * SX, (PH - 22) * SY);
  }

  function drawCursor(p: Pt) {
    const onPic = true, c = toCanvas(p);
    // the brush outline under the pen (screen only): dashed pink when the eraser is on
    if (onPic && (mode === 'PAINTING' || (mode === 'ANIMATION' && !cut)) && !pickArmed) {
      const rx = brush.size / 2 / PA * SX * zoom, ry = brush.size / 2 * SY * zoom;
      if (rx > 6) {
        g.save(); g.lineWidth = 1.5;
        g.setLineDash(eraser !== 'off' ? [6, 4] : []);
        g.strokeStyle = eraser !== 'off' ? C.pink : 'rgba(255,255,255,.55)';
        g.beginPath(); g.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2); g.stroke();
        g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineDashOffset = 5; g.beginPath(); g.ellipse(c.x, c.y, rx + 1.5, ry + 1.5, 0, 0, Math.PI * 2); g.stroke();
        g.restore();
      }
    }
    // the machine's cursor: a small yellow cross with a dark outline (video frames)
    g.lineWidth = 5; g.strokeStyle = '#000';
    g.beginPath(); g.moveTo(c.x - 13, c.y); g.lineTo(c.x + 13, c.y); g.moveTo(c.x, c.y - 13); g.lineTo(c.x, c.y + 13); g.stroke();
    g.lineWidth = 2.5; g.strokeStyle = C.cursor; g.stroke();
  }

  // ---------- the pen ----------
  const pos = (e: PointerEvent) => {
    const r = screen.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * PW, y: (e.clientY - r.top) / r.height * PH };
  };
  const toPic = (s: Pt) => { const v = view(); return { x: v.x0 + s.x / zoom, y: v.y0 + s.y / zoom }; };
  const pressure = (e: PointerEvent) => (e.pointerType === 'pen' ? (e.pressure || 0.5) : S.mousePressure);

  let smearLast: Pt | null = null, pickArmed = false;
  // screen-only helpers (never in the picture or exports): safe areas, centre cross, a tracing picture, panning
  let safeOn = false, crossOn = false, traceImg: HTMLImageElement | null = null, traceOpacity = 40, traceOn = true;
  // ---------- layers (app extra; see layers.ts). Bottom first. sel = the layer being worked on (null = the picture itself) ----------
  let layers: Ly.Layer[] = [], sel: number | null = null;
  /** how many layers sit under the picture (0 = the picture is at the bottom, as the machine's frame store was) */
  let picAt = 0;
  type LTool = 'move' | 'rotate' | 'skew' | 'persp' | 'warp' | 'crop' | 'paint';
  let ltool: LTool = 'move', aspectLock = true;
  // painting on a layer: its picture or its mask (fix 2); "show hidden" ghosts what the mask hides (screen only)
  let lpaint: 'pixels' | 'mask' = 'pixels', ghostOn = false, picLocked = false;
  const picked = new Set<number>();          // more layers chosen with Ctrl / Shift (for lining up)
  const selLayer = () => layers.find((l) => l.id === sel) ?? null;
  const anyLayers = () => layers.some((l) => l.visible && l.opacity > 0);
  /** the picture as it will be exported: the frame store with every visible layer pressed into it */
  const flatBuf = new Uint8ClampedArray(PW * PH * 4);
  /** a frame with the layers pressed in (the layers sit over every animation frame alike) */
  function flat(st: Store = store): Store {
    // layers under the picture are pressed into a clean store first, then the picture goes over them where its key is set
    let base = st;
    if (underOn()) {
      const ru = Ly.flattenRGBA(layers, undefined, 0, picAt);
      if (ru) { base = new Store(); base.stick(ru); base.over(st); }
    }
    const top = layers.slice(picAt), blends = top.some((l) => l.visible && l.blend !== 'normal');
    if (blends) base.toRGBA(flatBuf);
    const rgba = Ly.flattenRGBA(layers, blends ? flatBuf : undefined, picAt);
    if (!rgba) return base;
    const f = base === st ? st.clone() : base; f.stick(rgba); return f;
  }
  const clampAt = (n: unknown) => Math.max(0, Math.min(layers.length, Number.isFinite(n) ? Math.round(n as number) : 0));
  /** a visible layer sits under the picture */
  function underOn() { return picAt > 0 && layers.slice(0, picAt).some((l) => l.visible && l.opacity > 0); }
  let spaceHeld = false, panFrom: { x: number; y: number; zc: Pt } | null = null, lastDab: Pt | null = null;

  screen.addEventListener('pointerdown', (e) => {
    screen.setPointerCapture(e.pointerId);
    const s = pos(e); message = '';
    const p = toPic(s);
    pointerIsDown = true; lastInput = performance.now();
    if (spaceHeld || e.button === 1) { const v = view(); panFrom = { x: e.clientX, y: e.clientY, zc: { x: v.x0 + v.w / 2, y: v.y0 + v.h / 2 } }; return; }   // Space-drag or middle-drag moves round
    if (playing) { playing = false; goFrame(frame); return; }
    if (browse && mode === 'LIBRARY') { void browseTap(s); return; }
    if (pickArmed || e.altKey || e.button === 2) {  // pick (or Alt-click / right-click) takes the picture's colour
      brush.colour = flat().get(p.x, p.y); pickArmed = false; say('Colour taken from the picture.'); dirty = true; return;
    }
    if (selTool !== 'off') { selDraft = [p]; return; }   // drawing a selection
    if (layerDown(s, p, e)) { viewDirty = true; return; }
    const B = blocked();
    if (B) { say(`${B.msg} Nothing was changed: "${B.fix}" in the Layers box sorts it.`); return; }
    if (mode === 'PAINTING') {
      snap();
      const b = brushFor(e);
      stroke = new Stroke((x, y, pr) => dab(store, b, x, y, pr, drawSten ? () => 1 : protect, drawSten ? 'stencil' : 'picture', sten), b);
      if (e.shiftKey && lastDab) { stroke.start(lastDab.x, lastDab.y, pressure(e)); stroke.move(p.x, p.y, pressure(e)); }   // Shift-click: a straight line from the last mark
      else stroke.start(p.x, p.y, pressure(e));
    } else if (mode === 'GRAPHICS') graphicsTap(p);
    else if (mode === 'ANIMATION' && cut) { cut.tacked = !cut.tacked; if (!cut.tacked) { cut.x = p.x; cut.y = p.y; } }
    else if (mode === 'ANIMATION') {
      snap();
      const b = brushFor(e);
      stroke = new Stroke((x, y, pr) => dab(store, b, x, y, pr, drawSten ? () => 1 : protect, drawSten ? 'stencil' : 'picture', sten), b);
      stroke.start(p.x, p.y, pressure(e));
    }
    else if (mode === 'PASTEUP') {
      if (textOn) return;
      if (cut) {
        if (smear) { snap(); smearLast = p; stampCut(p); return; }
        cut.tacked = !cut.tacked; if (!cut.tacked) { cut.x = p.x; cut.y = p.y; }
        say(cut.tacked ? 'Tacked. Touch stick to make it permanent, or touch the picture to pick it up again.' : 'Picked up.');
      } else lasso = [p];
    }
    dirty = true;
  });

  // fix 13: double-click any text layer on the picture to edit its words (click away keeps them)
  screen.addEventListener('dblclick', (e) => {
    const p = toPic(pos(e as PointerEvent));
    const T = [...layers].reverse().find((l) => l.visible && l.kind === 'text' && inside(l, p));
    if (!T) return;
    sel = T.id; picked.clear(); syncPanels(true);
    const inp = document.querySelector('.paint-textlayer-input') as HTMLInputElement | null;
    if (inp) { inp.focus(); inp.select(); }
    say(`Editing "${T.name}": type the new words, then click anywhere else to keep them.`);
  });
  screen.addEventListener('pointermove', (e) => {
    const s = pos(e);
    if (panFrom) {
      const r = screen.getBoundingClientRect();
      zc = { x: panFrom.zc.x - (e.clientX - panFrom.x) / r.width * PW / zoom, y: panFrom.zc.y - (e.clientY - panFrom.y) / r.height * PH / zoom };
      const v = view(); zc = { x: v.x0 + v.w / 2, y: v.y0 + v.h / 2 }; toBars(); viewDirty = true; return;
    }
    lastInput = performance.now();
    hover = toPic(s);
    if (selDraft && e.buttons) { if (selTool === 'box') selDraft = [selDraft[0], hover]; else selDraft.push(hover); viewDirty = true; return; }
    if (layerMove(hover, e)) { viewDirty = true; return; }
    helpText = layers.length || picLocked ? `${targetText()}.${mode === 'PAINTING' ? ' Alt-click or right-click takes a colour.' : ''}` : mode === 'PAINTING' ? 'Paint with the pen. Alt-click or right-click takes a colour from the picture.' : '';
    const p = hover;
    if (stroke) stroke.move(p.x, p.y, pressure(e));
    if (lasso && e.buttons) lasso.push(p);
    if (cut && !cut.tacked) { cut.x = p.x; cut.y = p.y; }
    if (smearLast && e.buttons && cut) {
      const d = Math.hypot((p.x - smearLast.x) * PA, p.y - smearLast.y);
      if (d > 3) { stampCut(p); smearLast = p; }
    }
    if ((stroke && ldrag?.kind !== 'stroke') || smearLast) dirty = true; else viewDirty = true;   // a layer stroke or only the pen moved: the picture itself is unchanged
  });

  const finish = (e: PointerEvent) => {
    void e;
    pointerIsDown = false; lastInput = performance.now();
    if (selDraft) {
      const d = selDraft; selDraft = null;
      if (selTool === 'box' && d.length === 2 && Math.abs(d[1].x - d[0].x) > 1 && Math.abs(d[1].y - d[0].y) > 1) {
        const [a, b] = d; setSel([{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }]);
      } else if (selTool === 'lasso' && d.length > 3) setSel(d);
      else setSel(null);
      say(selPoly ? 'Selected: brushes, fills, shapes, erasing and sticking stay inside it (layers too). "clear selection" or Esc lets go.' : 'Selection cleared.');
      syncPanels(true); return;
    }
    if (layerUp()) { viewDirty = true; return; }
    if (panFrom) { panFrom = null; return; }
    if (stroke) { stroke.end(); stroke = null; if (mode === 'PAINTING') lastDab = hover; }
    if (smearLast) { smearLast = null; if (cut) cut.tacked = false; }
    if (lasso) {
      const pts = lasso; lasso = null;
      flat().toRGBA(picImg.data);   // cut what you see: the picture with its layers
      const c = cutFromPicture(picImg.data, pts, brush.style === 'airbrush' ? brush.size / 4 : 0);
      if (c) { cut = { ...c, mask: c.src, fill: null }; lastCut = cut; markLook(); say('Cut. Move it with the pen; touch to tack it down, then stick.'); }
    }
    dirty = true;
  };
  screen.addEventListener('pointerup', finish);
  screen.addEventListener('pointercancel', finish);

  screen.addEventListener('pointerleave', () => { hover = null; viewDirty = true; });
  screen.addEventListener('contextmenu', (e) => e.preventDefault());
  screen.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!cut || e.ctrlKey) { stepZoom(e.deltaY < 0 ? 1 : -1, toPic(pos(e as unknown as PointerEvent))); return; }   // the wheel zooms (with a cut-out on the pen: Ctrl + wheel)
    if (e.shiftKey) cut.angle = (cut.angle + Math.sign(e.deltaY) * 5) % 360;
    else cut.scale = Math.max(0.05, Math.min(8, cut.scale * (e.deltaY < 0 ? 1.05 : 1 / 1.05)));
    dirty = true;
  }, { passive: false });

  function stampCut(p: Pt) {
    if (!cut) return;
    cut.x = p.x; cut.y = p.y;
    store.stick(place(cut, cutLook()).getContext('2d')!.getImageData(0, 0, PW, PH).data, protect);
  }

  function graphicsTap(p0: Pt) {
    if (bucket !== 'off') return bucketTap(p0);
    const p = constrain(p0, shapeA, gridOn ? gridSize : 0, straight);
    if (!shapeA) { shapeA = p; return; }
    if (shape === 'lines' && Math.hypot((p.x - shapeA.x) * PA, p.y - shapeA.y) < 3) { shapeA = null; return; }
    snap(`Drew a ${shape}`);
    const pts = outline(shape, shapeA, p);
    if (filled && shape !== 'line' && shape !== 'lines') fillOutline(store, brush, pts, protect);
    else strokeOutline(store, brush, pts, protect);
    shapeA = shape === 'lines' ? p : null;
  }

  /** The paint bucket's area: every joined pixel (4-way, like the home-computer paint programs) whose colour and key
   *  are within the tolerance of the touched one. The paint system's own fill isn't documented: stand-in. */
  type Area = { m: Uint8Array; x0: number; y0: number; x1: number; y1: number };
  function floodArea(p: Pt): Area {
    const sx = Math.max(0, Math.min(PW - 1, Math.round(p.x))), sy = Math.max(0, Math.min(PH - 1, Math.round(p.y)));
    const hw = PW >> 1, si = sy * PW + sx, sc = sy * hw + (sx >> 1);
    const Y0 = store.Y[si], B0 = store.Cb[sc], R0 = store.Cr[sc], K0 = store.K[si] >= 128;
    const same = (i: number, x: number, y: number) => {
      const c = y * hw + (x >> 1);
      return (store.K[i] >= 128) === K0 && Math.abs(store.Y[i] - Y0) + Math.abs(store.Cb[c] - B0) + Math.abs(store.Cr[c] - R0) <= fillTol;
    };
    const m = new Uint8Array(PW * PH), q = new Int32Array(PW * PH);
    let n = 0, x0 = sx, x1 = sx, y0 = sy, y1 = sy;
    m[si] = 1; q[n++] = si;
    while (n) {
      const i = q[--n], x = i % PW, y = (i - x) / PW;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      const tryAt = (j: number, jx: number, jy: number) => { if (!m[j] && same(j, jx, jy)) { m[j] = 1; q[n++] = j; } };
      if (x > 0) tryAt(i - 1, x - 1, y); if (x < PW - 1) tryAt(i + 1, x + 1, y);
      if (y > 0) tryAt(i - PW, x, y - 1); if (y < PH - 1) tryAt(i + PW, x, y + 1);
    }
    return { m, x0, y0, x1, y1 };
  }

  function bucketTap(p: Pt) {
    if (bucket === 'grad' && !gradA) { gradA = { p, area: floodArea(p) }; return say('Now touch where the shade ends.'); }
    const A = bucket === 'grad' && gradA!.area ? gradA!.area : floodArea(p);
    const cover = (x: number, y: number) => A.m[y * PW + x] * protect(x, y);
    snap(bucket === 'grad' ? 'Gradient fill' : bucket === 'keyout' ? 'Keyed out' : 'Filled');
    if (bucket === 'fill') store.blend(A.x0, A.y0, A.x1, A.y1, brush.colour, 'paint', 0, cover);
    else if (bucket === 'keyout') store.reveal(clean, A.x0, A.y0, A.x1, A.y1, cover);
    else { gradFill(A, gradA!.p, p, cover); gradA = null; }
    dirty = true;
    say(bucket === 'fill' ? 'Filled.' : bucket === 'grad' ? 'Grad filled.' : 'Keyed out: see-through in "export key".');
  }

  /** A straight shade across the area from colour `gradFrom` at a to the current colour at b, laid into the 4:2:2
   *  store (brightness per pixel, colour per pixel pair) with a random rounding so 8-bit steps don't band. */
  function gradFill(A: Area, a: Pt, b: Pt, cover: (x: number, y: number) => number) {
    const dx = (b.x - a.x) * PA, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1;
    const c0 = gradFrom, c1 = brush.colour, hw = PW >> 1, r = (v: number) => Math.max(0, Math.min(255, Math.floor(v + Math.random())));
    const tAt = (x: number, y: number) => Math.max(0, Math.min(1, (((x - a.x) * PA) * dx + (y - a.y) * dy) / len2));
    for (let y = A.y0; y <= A.y1; y++) for (let x = A.x0 & ~1; x <= A.x1; x += 2) {
      const k0 = cover(x, y), k1 = x + 1 < PW ? cover(x + 1, y) : 0;
      if (k0 <= 0 && k1 <= 0) continue;
      const i = y * PW + x, c = y * hw + (x >> 1);
      const t0 = tAt(x, y), t1 = tAt(x + 1, y);
      if (k0 > 0) { store.Y[i] = r(store.Y[i] + (c0[0] + (c1[0] - c0[0]) * t0 - store.Y[i]) * k0); store.K[i] = r(store.K[i] + (255 - store.K[i]) * k0); }
      if (k1 > 0) { store.Y[i + 1] = r(store.Y[i + 1] + (c0[0] + (c1[0] - c0[0]) * t1 - store.Y[i + 1]) * k1); store.K[i + 1] = r(store.K[i + 1] + (255 - store.K[i + 1]) * k1); }
      const k = (Math.max(0, k0) + Math.max(0, k1)) / 2, t = (t0 + t1) / 2;
      store.Cb[c] = r(store.Cb[c] + (c0[1] + (c1[1] - c0[1]) * t - store.Cb[c]) * k);
      store.Cr[c] = r(store.Cr[c] + (c0[2] + (c1[2] - c0[2]) * t - store.Cr[c]) * k);
    }
  }

  async function browseTap(s: Pt) {
    const items = entries.slice(browsePage * 12, browsePage * 12 + 12);
    const i = items.findIndex((_, j) => { const c = browseCell(j); return s.x >= c.x && s.x <= c.x + c.w && s.y >= c.y && s.y <= c.y + c.h; });
    if (i < 0) return;
    const e = items[i];
    if (deleteArmed) { await Lib.remove(e.id!); deleteArmed = false; await refreshList(); say(`Deleted "${e.title}".`); return; }
    snap('Called up from the library'); Lib.load(e, store); restore = store.clone(); browse = false;
    layers = await Promise.all((e.layers ?? []).map(Ly.unpack)); picAt = clampAt(e.pictureAt); sel = null; picked.clear(); dirty = true; syncPanels(true);
    say(`Called up "${e.title}"${layers.length ? ` with its ${layers.length} layer${layers.length > 1 ? 's' : ''}, still editable` : ''}.`);
  }


  // ---------- the side panels (MolkeFKIC, 3 Dec 2026: menu on the left, palette on the right, Windows 98 boxes) ----------
  // The menus are the same keys the machine's strip had; only where they sit changed. The picture is never covered.
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k.startsWith('on') && typeof v === 'function') (n as unknown as Record<string, unknown>)[k] = v;
      else if (k === 'class') n.className = String(v); else if (v !== undefined && v !== false) n.setAttribute(k, String(v));
    }
    n.append(...kids); return n;
  };
  const box = (title: string, dock: 'left' | 'right', ...kids: Node[]) => {
    const f = el('fieldset', dock === 'left' ? { 'data-dock': 'left' } : {}, el('legend', {}, title), ...kids);
    return f;
  };
  const hint = (n: HTMLElement, h: string) => {
    n.title = h;
    n.addEventListener('mouseenter', () => { helpText = h; message = ''; showHelp(); });
    n.addEventListener('mouseleave', () => { helpText = ''; showHelp(); });
    return n;
  };
  const after = () => { dirty = true; lookDirty = true; };
  let updaters: (() => void)[] = [];
  function slider(id: string, help: string) {
    const v = VALS[id];
    const range = el('input', { type: 'range', min: v.min, max: v.max, step: 1 }) as HTMLInputElement;
    const num = el('input', { type: 'number', min: v.min, max: v.max, step: 1 }) as HTMLInputElement;
    const undoIt = () => { const L = selLayer(); if (v.undo && L) snapOnce(`${v.undo} ${L.name}`); };
    const put = (n: number) => { if (Number.isFinite(n)) { undoIt(); setVal(id, n); } after(); };
    range.oninput = () => put(Number(range.value)); num.onchange = () => put(Number(num.value));
    const minus = el('button', { class: 'nudge', title: 'One down', onclick: (e: Event) => { e.preventDefault(); put(v.get() - 1); } }, '−');
    const plus = el('button', { class: 'nudge', title: 'One up', onclick: (e: Event) => { e.preventDefault(); put(v.get() + 1); } }, '+');
    const lab = el('label', { class: 'f slider' }, v.label || 'edge size', el('span', { class: 'slider-row' }, minus, range, plus, num));
    updaters.push(() => {
      const x = String(v.get()); if (range.value !== x) range.value = x; if (document.activeElement !== num && num.value !== x) num.value = x;
      if (v.def) lab.classList.toggle('paint-changed', v.get() !== v.def());   // fix 9: a setting moved off its default shows in pink
    });
    return hint(lab, help + (v.def ? ' Pink = changed from the usual; "reset tool" puts it back.' : ''));
  }
  function keyEl(k: Key) {
    if (k.kind === 'value' && k.id) return slider(k.id, k.help);
    if (k.kind === 'swatch') {
      const sw = el('button', { class: 'key paint-chip', disabled: !k.act }) as HTMLButtonElement;
      sw.style.background = k.colour ?? '#000'; if (k.act) sw.onclick = () => { k.act!({ long: false }); after(); };
      return hint(sw, k.help);
    }
    const b = el('button', { class: `key${k.on ? ' on' : ''}${k.kind === 'field' ? ' dark' : ''}`, disabled: !!k.disabled }, k.label) as HTMLButtonElement;
    if (k.label === 'flick' && mode === 'ANIMATION') {   // hold to see the frame before
      b.onpointerdown = () => { if (frame > 0) { flick = true; frames[frame]?.copyFrom(store); dirty = true; } };
      b.onpointerup = b.onpointerleave = () => { if (flick) { flick = false; dirty = true; } };
    } else if (k.act) b.onclick = () => {
      k.act!({ long: false });
      // picking a brush or drawing tool while a layer is chosen means "use it on the layer" (no hidden mode to find)
      if (k.tool && selLayer() && (mode === 'PAINTING' || mode === 'GRAPHICS') && !drawSten) { ltool = 'paint'; selTool = 'off'; }
      after();
    };
    return hint(b, k.help);
  }
  /** one row of buttons per column of the machine's strip, value keys as sliders under them */
  function keyGroups(list: Key[]) {
    // a colour swatch with a key beside it on the same row (edge colour, grad "from") becomes one key with the chip in it
    const chips = new Map<Key, string>();
    list = list.filter((sw) => {
      if (sw.kind !== 'swatch') return true;
      const k = list.filter((o) => o.kind !== 'swatch' && o.y === sw.y && o.x > sw.x && o.x - sw.x < 60).sort((a, b) => a.x - b.x)[0];
      if (!k) return true;
      chips.set(k, sw.colour ?? '#000');
      return false;
    });
    const cols = new Map<number, Key[]>();
    for (const k of list) { const c = Math.round(k.x); (cols.get(c) ?? cols.set(c, []).get(c)!).push(k); }
    const out: Node[] = [];
    [...cols.keys()].sort((a, b) => a - b).forEach((c) => {
      const ks = cols.get(c)!.sort((a, b) => a.y - b.y || a.x - b.x);
      const btns = ks.filter((k) => k.kind !== 'value'), vals = ks.filter((k) => k.kind === 'value');
      if (btns.length) out.push(el('div', { class: 'keys two paint-keys' }, ...btns.map((k) => {
        const b = keyEl(k), c = chips.get(k);
        if (c) { const chip = el('span', { class: 'paint-chip-in' }); chip.style.background = c; b.prepend(chip); }
        return b;
      })));
      vals.forEach((k) => out.push(keyEl(k)));
    });
    return out;
  }
  function textBox() {
    const isTitle = typing === 'title';
    const input = el('input', { type: 'text', class: 'paint-text', placeholder: isTitle ? 'picture title' : 'type here', maxlength: isTitle ? 30 : 200 }) as HTMLInputElement;
    input.value = text;
    input.oninput = () => { text = input.value; markLook(); };
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); void endTyping(); } };
    updaters.push(() => { if (input.value !== text) input.value = text; });
    setTimeout(() => input.focus(), 0);
    const kids: Node[] = [hint(input, isTitle ? 'the picture title.' : 'type the words here (or straight on the keyboard).')];
    const row: HTMLElement[] = [];
    if (!isTitle) row.push(hint(el('button', { class: 'key', onclick: () => { ts.face = (ts.face + 1) % FACES.length; markLook(); syncPanels(true); } }, FACES[ts.face].name),
      `font: click to change. The machine's ${FACES[ts.face].name.toLowerCase()} style, drawn with the free font ${FACES[ts.face].like}.`));
    row.push(hint(el('button', { class: 'key red', onclick: () => { void endTyping(); after(); } }, 'end'),
      isTitle ? 'end: save the picture under this title.' : 'end: the type becomes a cut-out on the pen. Place it, then stick.'));
    row.push(hint(el('button', { class: 'key', onclick: () => { text = ''; markLook(); } }, 'clear'), 'clear: start the line again.'));
    kids.push(el('div', { class: 'keys two paint-keys' }, ...row));
    if (!isTitle) kids.push(slider('height', 'height: the size of the type in TV lines.'), slider('kern', 'kern: space between letters.'), slider('space', 'space: the gap for a space.'));
    return box(isTitle ? 'Title' : 'Text', 'left', ...kids);
  }

  // the palette (right panel): pots, the mixing area and brush sizes
  const mixCanvas = el('canvas', { width: MIX.w, height: MIX.h, class: 'paint-mix' }) as HTMLCanvasElement;
  // the wrapper takes its width from the box and its height from the drag corner; the canvas follows it pixel for pixel
  const mixWrap = el('div', { class: 'paint-mixwrap' }, mixCanvas) as HTMLElement;
  let mixImg = new ImageData(MIX.w, MIX.h);
  const drawMix = () => { mix.toRGBA(mixImg.data); mixCanvas.getContext('2d')!.putImageData(mixImg, 0, 0); };
  // a new size keeps the old mix in the top-left corner; new space is white, like the start
  const sizeMix = (w: number, h: number) => {
    w = Math.max(2, w & ~1); h = Math.max(2, h);
    if (w === mix.w && h === mix.h) return;
    const n = new Store(w, h); n.fill(hexToYcc('#fefefe'), 255);
    const cw = Math.min(w, mix.w), ch = Math.min(h, mix.h);
    for (let y = 0; y < ch; y++) {
      n.Y.set(mix.Y.subarray(y * mix.w, y * mix.w + cw), y * w); n.K.set(mix.K.subarray(y * mix.w, y * mix.w + cw), y * w);
      n.Cb.set(mix.Cb.subarray(y * (mix.w >> 1), y * (mix.w >> 1) + (cw >> 1)), y * (w >> 1)); n.Cr.set(mix.Cr.subarray(y * (mix.w >> 1), y * (mix.w >> 1) + (cw >> 1)), y * (w >> 1));
    }
    mix = n; MIX.w = w; MIX.h = h; mixCanvas.width = w; mixCanvas.height = h; mixImg = new ImageData(w, h); drawMix();
  };
  new ResizeObserver(() => { if (mixWrap.clientWidth > 0 && mixWrap.clientHeight > 0) sizeMix(mixWrap.clientWidth, mixWrap.clientHeight); }).observe(mixWrap);
  {
    let start: { x: number; y: number; p: number } | null = null, mstroke: Stroke | null = null;
    const at = (e: PointerEvent) => { const r = mixCanvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * MIX.w, y: (e.clientY - r.top) / r.height * MIX.h }; };
    mixCanvas.addEventListener('pointerdown', (e) => { mixCanvas.setPointerCapture(e.pointerId); start = { ...at(e), p: pressure(e) }; });
    mixCanvas.addEventListener('pointermove', (e) => {
      if (!start) return;
      const q = at(e);
      if (!mstroke && Math.hypot(q.x - start.x, q.y - start.y) > 1.5) {   // a drag paints into the mixing area
        const b = { ...brush };
        mstroke = new Stroke((x, y, p) => dab(mix, b, x, y, p, () => 1), b);
        mstroke.start(start.x, start.y, start.p);
      }
      if (mstroke) { mstroke.move(q.x, q.y, pressure(e)); drawMix(); }
    });
    mixCanvas.addEventListener('pointerup', (e) => {
      if (mstroke) { mstroke.end(); mstroke = null; drawMix(); }
      else if (start) { const q = at(e); brush.colour = mix.get(q.x, q.y); dirty = true; }   // a plain touch picks the mixed colour up
      start = null;
    });
  }
  hint(mixCanvas, 'mixing area: drag to paint into it (light pressure mixes, the air brush blends softest); click to pick up the mixed colour.');
  function paletteBoxes() {
    const own = potSet === 'own';
    const cur = el('div', { class: 'paint-current' });
    cur.style.background = colourHex();
    const list = own ? pots : PRESETS[potSet] ?? S.pots;
    const potEls = list.map((hex, i) => {
      const b = el('button', { class: 'paint-pot' }) as HTMLButtonElement;
      b.style.background = hex;
      let timer = 0, long = false;
      const fill = () => {
        if (!own) return say('These pots are fixed. Choose "Your pots" to fill your own.');
        potUndo = { i, hex }; pots[i] = colourHex(); savePots(); after();
        say(`Pot filled (it was ${hex}). "undo pot" puts it back.`);
      };
      b.onpointerdown = () => { long = false; timer = window.setTimeout(() => { long = true; fill(); }, 600); };
      b.onpointerup = b.onpointerleave = () => window.clearTimeout(timer);
      b.onclick = (e) => { if (long) return; if (e.shiftKey) return fill(); brush.colour = hexToYcc(hex); after(); };
      return hint(b, own ? `your pot ${hex}: click to use it. Hold (or Shift-click) to fill it with the current colour.`
        : `pot ${hex}: click to use it. These pots are fixed: choose "Your pots" to fill your own.`);
    });
    // exact colours: type a hex code, or the system colour picker (the colour still goes into the 4:2:2 store as usual)
    const hexIn = hint(el('input', { type: 'text', class: 'paint-hex', value: colourHex().toUpperCase(), maxlength: 7, spellcheck: 'false' }) as HTMLInputElement,
      'hex: type a colour code such as #E406A2 and press Enter.') as HTMLInputElement;
    hexIn.onchange = () => {
      const v = hexIn.value.trim().replace(/^#?/, '#');
      if (/^#[0-9a-fA-F]{6}$/.test(v)) { brush.colour = hexToYcc(v.toLowerCase()); after(); } else { say('Type a colour as # and six figures, like #E406A2.'); hexIn.value = colourHex().toUpperCase(); }
    };
    const wheel = hint(el('input', { type: 'color', class: 'paint-wheel', value: colourHex() }) as HTMLInputElement, 'colour picker: choose any colour.') as HTMLInputElement;
    wheel.onchange = () => { brush.colour = hexToYcc(wheel.value); after(); };
    const potSel = el('select', {}, ...[['standard', 'Standard pots'], ['own', 'Your pots'], ...Object.keys(PRESETS).map((n) => [n, `Preset: ${n}`])].map(([v, t]) =>
      el('option', { value: v, ...(v === potSet ? { selected: 'selected' } : {}) }, t))) as HTMLSelectElement;
    potSel.onchange = () => { setPotSet(potSel.value); after(); };
    const k = (l: string, on: boolean, h: string, act: () => void, cls = '') => hint(el('button', { class: `key${on ? ' on' : ''} ${cls}`, onclick: () => { act(); after(); } }, l), h);
    const sizes = S.brushSizes.map((d, i) => {
      const dot = el('span', { class: 'paint-dot' }); dot.style.width = dot.style.height = `${[2, 4, 7, 10, 14][i]}px`;
      const b = el('button', { class: 'key paint-size', onclick: () => { sizeIdx = i; brush.size = d; after(); } }, dot);
      updaters.push(() => b.classList.toggle('on', sizeIdx === i));
      return hint(b, `brush size ${i + 1} of 5 (${d} lines across). Keys 1-5.`);
    });
    drawMix();
    return [
      box('Colour', 'right',
        el('div', { class: 'paint-cur-row' }, hint(cur, 'the current colour.'), hexIn, wheel),
        hint(el('label', { class: 'f' }, 'pots', potSel), 'pots: the standard pots (fixed), your own 35 pots (hold one to fill it), or one of the game\'s palettes.'),
        el('div', { class: 'paint-pots' }, ...potEls),
        ...(recent.length > 1 ? [el('div', { class: 'small' }, 'recent'), el('div', { class: 'paint-pots paint-recent' }, ...recent.slice(1).map((h) => {
          const b = el('button', { class: 'paint-pot', onclick: () => { brush.colour = hexToYcc(h); after(); } }) as HTMLButtonElement;
          b.style.background = h; return hint(b, `recent colour ${h}: click to use it again.`);
        }))] : []),
        el('div', { class: 'keys two paint-keys' },
          k('pick', pickArmed, 'pick: click it, then click the picture to take a colour from it (or Alt-click / right-click the picture any time).', () => { pickArmed = !pickArmed; }),
          (() => { const b = k('undo pot', false, potUndo ? `undo pot: put back the colour you last filled over (${potUndo.hex}).` : 'undo pot: nothing to put back yet.',
            () => { if (!potUndo) return; pots[potUndo.i] = potUndo.hex; savePots(); potUndo = null; say('Pot put back.'); }) as HTMLButtonElement; b.disabled = !potUndo; return b; })())),
      layersBox(),
      historyBox(),
      box('Mixing area', 'right', mixWrap),
      box('View', 'right',
        el('div', { class: 'keys two paint-keys' },
          k('safe areas', safeOn, `safe areas: show action safe (${S.safeArea.action} %, yellow) and title safe (${S.safeArea.title} %, cyan), where a 90s TV could cut the picture off. Screen only.`, () => { safeOn = !safeOn; }),
          k('centre', crossOn, 'centre: a cross at the middle of the picture. Screen only.', () => { crossOn = !crossOn; }),
          k('trace picture', false, 'trace picture: load a picture to see through the canvas and paint over. It never goes into your picture or exports.', loadTrace),
          k(traceImg && traceOn ? 'hide trace' : 'show trace', false, 'show / hide the tracing picture.', () => { traceOn = !traceOn; }),
          k('clear trace', false, 'clear trace: remove the tracing picture.', () => { traceImg = null; }),
          k('reset docks', false, 'reset docks: puts every box back where it started. Your picture and layers are not touched.', () => resetDocks('paint'))),
        ...(traceImg ? [slider('trace', 'trace %: how strongly the tracing picture shows.')] : []),
        hint(el('label', { class: 'f' }, 'area', (() => {
          const s = el('select', {}, ...Object.entries(AREAS).map(([k2, a]) => el('option', { value: k2, ...(k2 === area ? { selected: 'selected' } : {}) }, a.label))) as HTMLSelectElement;
          s.onchange = () => { area = s.value; try { localStorage.setItem('fkic.paintArea', area); } catch { /* */ } viewDirty = true; };
          return s;
        })()), 'area: a working area inside the same 720 x 576 frame (16:9, square logo, lower third). Outside it is dimmed, and PNG exports are cut to it.')),
      box('Brush size', 'right', el('div', { class: 'keys paint-sizes' }, ...sizes),
        slider('bsize', 'size: any brush size from 1 to 160 TV lines across (the five buttons are the machine\'s presets).')),
    ];
  }

  function loadTrace() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = () => {
      const f = inp.files?.[0]; if (!f) return;
      const im = new Image(); im.onload = () => { traceImg = im; traceOn = true; dirty = true; say(`Tracing over ${f.name}. It is only on the screen.`); syncPanels(true); };
      im.src = URL.createObjectURL(f);
    };
    inp.click();
  }

  function layersBox() {
    const L = selLayer();
    const k = (l: string, on: boolean, h: string, act: () => void, dis = false) => {
      const b = hint(el('button', { class: `key${on ? ' on' : ''}`, onclick: () => { act(); after(); } }, l), h) as HTMLButtonElement; b.disabled = dis; return b;
    };
    // the rows are drawn by the shared Layers list (src/ui/layerlist.ts); top layer first, the picture at the bottom
    const thumbOf = (lay: Ly.Layer) => ({ ver: () => lay.ver, draw: (g: CanvasRenderingContext2D, w: number, h: number) => g.drawImage(Ly.drawn(lay), 0, 0, w, h) });
    const mkRow = (lay: Ly.Layer): LayerRow => ({
      id: lay.id, on: lay.id === sel, picked: picked.has(lay.id),
      label: () => `${lay.clip ? '↳ ' : ''}${lay.kind === 'text' ? 'T  ' : lay.kind === 'paint' ? '✎  ' : '▣  '}${lay.name}`,
      help: 'click to work on this layer; Ctrl-click or Shift-click to choose more for lining up.',
      visible: { get: () => lay.visible, set: (v) => { lay.visible = v; } },
      locked: { get: () => lay.locked, toggle: () => { lay.locked = !lay.locked; }, help: 'lock: a locked layer can\'t be moved, shaped or painted.' },
      thumb: thumbOf(lay),   // fix 14: big enough to see (the layer where it sits in the frame), redrawn when it settles
      move: (dir) => moveLayer(lay, dir),
    });
    const picRow: LayerRow = {
      id: null, on: sel === null, label: () => 'Picture (the frame store)',
      help: 'the picture itself: brushes, fills, cut-outs and stencils all work here. Move it with the arrows like any layer. A layer under it shows through where the picture\'s key is clear.',
      move: (dir) => movePicture(dir),
      locked: { get: () => picLocked, toggle: () => { picLocked = !picLocked; }, help: 'lock the picture itself: brushes, fills and cut-outs leave it alone.' },
      thumb: { ver: () => picVer, draw: (g, w, h) => {   // the frame store alone (the monitor may be showing the layers pressed in)
        const im = new ImageData(PW, PH); store.toRGBA(im.data); const t = canvas(PW, PH); t.getContext('2d')!.putImageData(im, 0, 0); g.drawImage(t, 0, 0, w, h);
      } },
    };
    // top first: the layers above the picture, the picture, then the layers under it
    const rows: LayerRow[] = [...layers.slice(picAt).reverse().map(mkRow), picRow, ...layers.slice(0, picAt).reverse().map(mkRow)];
    const LL = layerList(rows, {
      pick: (id, add) => {
        if (id !== null && add) {   // Ctrl / Shift: choose more layers (for lining up)
          if (picked.has(id)) picked.delete(id); else picked.add(id);
          if (sel === null) sel = id;
        } else { picked.clear(); sel = id; }
      },
      changed: () => { after(); syncPanels(true); },
      hint, idle: () => !busy(),
    });
    updaters.push(LL.update);
    // fix 1: always say what a press will act on, and if it can't, why, with the fix one click away
    const B = blocked();
    const work = el('div', { class: 'panel-display paint-working' }, targetText());
    updaters.push(() => { const t = targetText(); if (work.textContent !== t) work.textContent = t; });
    const kids: Node[] = [work];
    if (B) kids.push(el('div', { class: 'paint-blocked' }, el('span', {}, B.msg), k(B.fix, false, `${B.fix}: sorts it so the pen works again.`, () => { B.act(); dirty = true; })));
    kids.push(
      LL.el,
      el('div', { class: 'keys two paint-keys' },
        k('new layer', false, 'new layer: a clear layer the size of the frame, to paint on.', () => addLayer(Ly.blankLayer(uniqueName('Paint')))),
        k('add picture', false, 'add picture: a picture file as a layer. Its own pixels are kept, so sizing it again and again never makes it soft.', addPictureLayer),
        k('add text', false, 'add text: a text layer that stays editable (double-click it on the picture to edit).', () => { void addTextLayer(); }),
        k('copy this layer', false, 'copy this layer: a second copy just above it.', () => { if (L) { const c = Ly.cloneLayer(L); c.name = uniqueName(L.name.replace(/ \d+$/, '')); snap(`Copied ${L.name}`); if (layers.indexOf(L) < picAt) picAt++; layers.splice(layers.indexOf(L) + 1, 0, c); sel = c.id; dirty = true; } }, !L),
        k('delete this layer', false, 'delete this layer (undo brings it back). Also the Delete key.', () => { if (L) deleteLayer(L); }, !L),
        k('flatten all layers', false, 'flatten all layers: press every layer into the picture for good (undo takes it back). Exports always flatten for you anyway.', flattenAll, !layers.length),
        k('layers to EDIT', false, 'layers to EDIT: the picture and every showing layer go to the EDIT tab, each on its own picture layer, still movable and shapeable there (with keyframes).', () => { void sendLayers('edit'); }, !layers.length),
        k('layers to CAPTION', false, 'layers to CAPTION: every showing layer goes into the caption on screen as a logo layer (in the caption machine\'s eight colours). Change it here and send again to update it.', () => { void sendLayers('caption'); }, !layers.length)));
    if (L) {
      const T = (t: LTool, label: string, h: string) => k(label, ltool === t, h, () => { ltool = t; });
      const chosen = { blend: L.blend };
      kids.push(el('div', { class: 'small' }, 'tool'),
        el('div', { class: 'keys two paint-keys' },
          T('move', 'move / size', 'move / size: drag inside to move; corners size it, side handles stretch it; the round handle turns it. Arrow keys nudge (Shift: bigger steps).'),
          T('rotate', 'rotate', 'rotate: drag anywhere to turn it round its middle (Shift: 15° steps).'),
          T('skew', 'skew', 'skew: drag a side handle along its side to slant it.'),
          T('persp', 'perspective', 'perspective: drag any corner on its own.'),
          T('warp', 'warp', 'warp: drag any of the 16 points to bend it.'),
          T('crop', 'crop', 'crop: drag its edges in. Only this layer is cut, and nothing is thrown away: drag them out again any time.'),
          T('paint', 'paint / draw', 'paint / draw: brushes (PAINTING) and fills and shapes (GRAPHICS) work on this layer. Choosing any brush or GRAPHICS tool picks this for you. Choose its picture or its mask just below.'),
          k(aspectLock ? '🔒 shape' : '🔓 shape', aspectLock, 'shape lock: sizing keeps its shape (hold Shift for the other way).', () => { aspectLock = !aspectLock; })));
      if (ltool === 'paint') kids.push(el('div', { class: 'keys two paint-keys' },
        k('paint the picture', lpaint === 'pixels', 'paint the picture: brushes put paint on this layer; erase hides through its mask (nothing is lost) and restore shows it again.', () => { lpaint = 'pixels'; }),
        k('paint the mask', lpaint === 'mask', 'paint the mask: brushes hide parts of this layer, erase and restore show them again. The picture\'s edge glows red while you are on the mask.', () => { lpaint = 'mask'; }),
        k('show hidden', ghostOn, 'show hidden: what the mask hides shows faintly, so you can see what to bring back. Screen only.', () => { ghostOn = !ghostOn; })));
      kids.push(slider('lx', 'x: where its middle is, in picture pixels across.'), slider('ly', 'y: where its middle is, in TV lines down.'),
        slider('lw', 'width: along its own top edge, in picture pixels (keeps its shape while the lock is on).'), slider('lh', 'height: along its own side, in TV lines.'),
        slider('la', 'angle: its turn in degrees.'),
        el('div', { class: 'small' }, 'this layer'),
        el('div', { class: 'keys two paint-keys' },
          k('reset shape', false, 'reset shape: back to its own shape, flat and square-on.', () => { snap(`Reset the shape of ${L.name}`); Ly.fitLayer(L, L.kind === 'paint' ? 1 : 0.8); if (L.kind === 'paint') Ly.setCorners(L, [{ x: 0, y: 0 }, { x: PW, y: 0 }, { x: PW, y: PH }, { x: 0, y: PH }]); }, L.locked),
          k('reset crop', false, 'reset crop: the whole layer again.', () => { snap(`Uncropped ${L.name}`); L.crop = { l: 0, t: 0, r: 1, b: 1 }; L.ver = Ly.nv(); }, L.locked),
          k('flip this layer ↔', false, 'flip this layer left to right (only this layer, never the whole picture).', () => flipLayer(L, true), L.locked),
          k('flip this layer ↕', false, 'flip this layer upside down (only this layer).', () => flipLayer(L, false), L.locked),
          k('show all of it', false, 'show all of it: clear its mask so every part shows again.', () => { snap(`Cleared the mask of ${L.name}`); L.mask = Ly.makeMask(L.src.width, L.src.height); L.ver = Ly.nv(); }, L.locked),
          ...(L.kind === 'text' ? [k('make picture', false, 'make picture: turn the text into pixels you can paint on (the words stop being editable).', () => makePicture(L))] : [])),
        el('div', { class: 'small' }, 'mix'),
        el('div', { class: 'keys two paint-keys' }, ...(['normal', 'multiply', 'screen', 'add'] as Ly.Blend[]).map((m) => {
          const b = k(m, L.blend === m, ({ normal: 'normal: covers what is under it.', multiply: 'multiply: darkens, like a colour filter over what is under it.', screen: 'screen: lightens, like two projectors on one screen.', add: 'add: adds its light to what is under it (glows).' } as Record<string, string>)[m] + ' Point at it to see it before you choose. An app extra; the export is pressed into the frame store as usual.', () => { L.blend = chosen.blend; snap(`Mix ${m} on ${L.name}`); chosen.blend = m; L.blend = m; L.ver = Ly.nv(); });
          b.onmouseenter = () => { chosen.blend = L.blend; L.blend = m; dirty = true; };     // fix 15: see it live before choosing
          b.onmouseleave = () => { L.blend = chosen.blend; dirty = true; };
          updaters.push(() => b.classList.toggle('on', chosen.blend === m));
          return b;
        })));
      const clip = el('input', { type: 'checkbox' }) as HTMLInputElement; clip.checked = L.clip;
      clip.onchange = () => { snap(`${clip.checked ? 'Filled' : 'Unfilled'} the layer below with ${L.name}`); L.clip = clip.checked; L.ver = Ly.nv(); dirty = true; syncPanels(true); };
      kids.push(hint(el('label', { class: 'f' }, clip, 'fill the layer below'), 'fill the layer below: this layer only shows inside the layer under it. Put a picture above a text layer and tick it: the words are filled with the picture.'),
        slider('lop', 'opacity: how solid this layer is.'));
      const nm = el('input', { type: 'text', class: 'paint-text', value: L.name, maxlength: 40 }) as HTMLInputElement;
      nm.onchange = () => { const v = nm.value.trim(); if (v) { L.name = v; L.named = true; } syncPanels(true); };
      kids.push(hint(el('label', { class: 'f' }, 'name', nm), 'the layer\'s name. Layers name themselves until you give them one.'));
      // fix 12: line up and spread the chosen layers (one layer lines up with the frame or working area)
      const n = layers.filter((l) => l.id === sel || picked.has(l.id)).length;
      kids.push(el('div', { class: 'small' }, n > 1 ? `line up the ${n} chosen layers` : 'line up with the frame (Ctrl-click layers to line up several)'),
        el('div', { class: 'keys three paint-keys' },
          ...([['left', 'left edges'], ['centre', 'middles, across'], ['right', 'right edges'], ['top', 'top edges'], ['middle', 'middles, down'], ['bottom', 'bottom edges']] as [Align, string][])
            .map(([a, h]) => k(a, false, `${a}: line up the ${h} (whole pixels).`, () => lineUp(a))),
          k('spread ↔', false, 'spread across: equal gaps between three or more chosen layers.', () => lineUp('across'), n < 3),
          k('spread ↕', false, 'spread down: equal gaps between three or more chosen layers.', () => lineUp('down'), n < 3)));
    }
    return box('Layers', 'right', ...kids);
  }
  /** fix 8: every step in plain words; click one to go back to just before it, or forward again */
  /** Select: a box or lasso that every tool keeps inside (the picture and layers alike). DRAW STEN stays as it was. */
  function selectBox() {
    const k = (l: string, on: boolean, h: string, act: () => void, dis = false) => {
      const b = hint(el('button', { class: `key${on ? ' on' : ''}`, onclick: () => { act(); after(); syncPanels(true); } }, l), h) as HTMLButtonElement; b.disabled = dis; return b;
    };
    return box('Select', 'left', el('div', { class: 'keys two paint-keys' },
      k('select box', selTool === 'box', 'select box: drag a rectangle. Brushes, fills, shapes, erasing and sticking then stay inside it, on the picture and on layers. Touch it again to go back to your tool.', () => { selTool = selTool === 'box' ? 'off' : 'box'; }),
      k('select lasso', selTool === 'lasso', 'select lasso: draw round any shape. Touch it again to go back to your tool.', () => { selTool = selTool === 'lasso' ? 'off' : 'lasso'; }),
      k('invert', selInv, 'invert: work everywhere except the selection.', () => { if (selPoly) setSel(selPoly, !selInv); }, !selPoly),
      k('clear selection', false, 'clear selection (or Esc): work anywhere again.', () => { setSel(null); selTool = 'off'; }, !selPoly)));
  }
  function historyBox() {
    const H = historyList(hist, { changed: after, hint, foot: () => `${S.undoDepth} steps kept${frames.length > 1 ? ', for each frame' : ''}.` });
    updaters.push(H.fill);
    return box('History', 'right', H.list, H.foot);
  }
  function textLayerBox(L: Ly.Layer) {
    const t = L.text!;
    const input = el('input', { type: 'text', class: 'paint-text paint-textlayer-input', maxlength: 200 }) as HTMLInputElement;
    input.value = t.text;
    input.oninput = () => { snapOnce('Typed new words'); t.text = input.value; retext(L); dirty = true; };
    updaters.push(() => { if (document.activeElement !== input && input.value !== t.text) input.value = t.text; });
    const font = el('select', {}, ...FACES.map((f, i) => el('option', { value: String(i), ...(i === t.face ? { selected: 'selected' } : {}) }, f.name))) as HTMLSelectElement;
    font.onchange = () => { snap('Changed the font'); tset({ face: Number(font.value) }); };
    const edgeSel = el('select', {}, ...EDGES.map((e2) => el('option', { value: e2, ...(e2 === t.edge ? { selected: 'selected' } : {}) }, e2))) as HTMLSelectElement;
    edgeSel.onchange = () => { snap('Changed the edge'); tset({ edge: edgeSel.value as Ly.TextLook['edge'] }); syncPanels(true); };
    const chipKey = (label: string, colour: string, h: string, act: () => void) => {
      const b = el('button', { class: 'key', onclick: () => { snap(`Changed the ${label}`); act(); after(); } }, label); const c = el('span', { class: 'paint-chip-in' }); c.style.background = colour; b.prepend(c); return hint(b, h);
    };
    return box('Text layer', 'left',
      hint(input, 'the words. They stay editable until you choose "make picture".'),
      hint(el('label', { class: 'f' }, 'font', font), 'font: free look-alikes of the machine\'s fonts.'),
      slider('tlh', 'height: the size of the type in TV lines.'), slider('tlk', 'kern: space between letters.'), slider('tls', 'space: the gap for a space.'),
      el('div', { class: 'keys two paint-keys' },
        chipKey('colour', t.fill, 'colour: touch to give the type the current colour.', () => tset({ fill: colourHex() })),
        chipKey('edge colour', t.edgeColour, 'edge colour: touch to give the edge the current colour.', () => tset({ edgeColour: colourHex() }))),
      hint(el('label', { class: 'f' }, 'edge', edgeSel), 'edge: solid (none), outline (hollow), surround, shadow, emboss.'),
      ...(t.edge !== 'solid' ? [slider('tle', 'edge size.')] : []),
      ...(t.edge === 'shadow' ? [el('div', { class: 'keys two paint-keys' }, hint(el('button', { class: 'key', onclick: () => { tset({ edgeDir: (t.edgeDir + 1) % 8 }); after(); } }, `direction ${DIRS[t.edgeDir]}`), 'shadow direction: touch to turn it.'))] : []),
    );
  }

  let lastSig = '', built: HTMLElement[] = [];
  function syncPanels(force = false) {
    const ch = colourHex();
    if (ch !== lastColour) { lastColour = ch; recent = [ch, ...recent.filter((h) => h !== ch)].slice(0, 15); }
    const all = keys();
    const menu = all.filter((k) => k.x === COL.mode), modeKeys = all.filter((k) => k.x !== COL.mode), stKeys = stencilKeys();
    const sig = JSON.stringify([mode, textOn, typing, potSet, pots, recent, pickArmed, !!potUndo, picAt, layers.map((l) => [l.id, l.named || l.kind !== 'text' ? l.name : '', l.visible, l.kind, l.locked, l.clip, l.text?.fill, l.text?.edge, l.text?.edgeColour, l.text?.face, l.text?.edgeDir]), sel, ltool, aspectLock,
      lpaint, ghostOn, picLocked, selTool, !!selPoly, selInv, [...picked], stenOn, blocked()?.fix, eraser, area, safeOn, crossOn, !!traceImg, traceOn, ts.face, browse,
      [...menu, ...modeKeys, ...stKeys].map((k) => [k.label, k.on, k.disabled, k.colour, k.kind])]);
    if (!force && sig === lastSig) { updaters.forEach((u) => u()); return; }
    lastSig = sig; updaters = [];
    const leftBoxes: Node[] = [
      box('Menu', 'left', el('div', { class: 'keys two paint-keys' }, ...menu.map(keyEl))),
      box('Tools', 'left', ...keyGroups(modeKeys.map((k) => ({ ...k, tool: true }))), ...(mode === 'PAINTING' || mode === 'GRAPHICS' ? [el('div', { class: 'keys two paint-keys' },
        hint(el('button', { class: 'key', onclick: () => { resetTool(); after(); } }, 'reset tool'), 'reset tool: density, hardness and fill tolerance back to the usual (the pink ones).'))] : [])),
    ];
    leftBoxes.push(selectBox());
    if (textOn || typing === 'title') leftBoxes.push(textBox());
    if (selLayer()?.text) leftBoxes.push(textLayerBox(selLayer()!));
    leftBoxes.push(box('Stencil', 'left', ...keyGroups(stKeys)));
    const scroll = con.scrollTop;
    built.forEach((b) => b.remove());          // old boxes may sit in the left dock or a floating window, not the console
    built = [...leftBoxes as HTMLElement[], ...paletteBoxes()];
    con.replaceChildren(...built);
    con.scrollTop = scroll;
    updaters.forEach((u) => u());
  }

  // ---------- zoom (MolkeFKIC, 3 Dec 2026): − / + and bars to move round the picture. Screen only, never exported. ----------
  const ZOOMS = [1, 1.5, 2, 3, 4, 6, 8];
  const monitorEl = screen.parentElement as HTMLElement;
  const hbar = el('input', { type: 'range', class: 'paint-hbar', min: 0, max: 1000, value: 500 }) as HTMLInputElement;
  const vbar = el('input', { type: 'range', class: 'paint-vbar', min: 0, max: 1000, value: 500 }) as HTMLInputElement;
  const zoomOut = el('button', { class: 'nudge' }, '−') as HTMLButtonElement;
  const zoomIn = el('button', { class: 'nudge' }, '+') as HTMLButtonElement;
  const zoomFit = el('button', { class: 'key' }, 'fit') as HTMLButtonElement;
  const zoomLabel = el('span', { class: 'paint-zoom-val' }, '100%');
  const viewRow = el('div', { class: 'paint-view' });
  monitorEl.replaceWith(viewRow); viewRow.append(monitorEl, vbar);
  viewRow.after(el('div', { class: 'paint-zoom-row' }, hbar, el('span', { class: 'small' }, 'zoom'), zoomOut, zoomLabel, zoomIn, zoomFit));
  hint(zoomOut, 'zoom out (key -).'); hint(zoomIn, 'zoom in (key +). The picture you export is never zoomed.'); hint(zoomFit, 'fit: back to the whole picture.');
  hint(hbar, 'move the view left and right when zoomed in.'); hint(vbar, 'move the view up and down when zoomed in.');
  /** the view's centre from the bars (0..1000 across the room there is to move) */
  const fromBars = () => {
    const w = PW / zoom, h = PH / zoom;
    zc = { x: w / 2 + (PW - w) * Number(hbar.value) / 1000, y: h / 2 + (PH - h) * Number(vbar.value) / 1000 };
    dirty = true;
  };
  const toBars = () => {
    const v = view();
    hbar.value = String(PW - v.w > 0 ? Math.round(v.x0 / (PW - v.w) * 1000) : 500);
    vbar.value = String(PH - v.h > 0 ? Math.round(v.y0 / (PH - v.h) * 1000) : 500);
    hbar.disabled = vbar.disabled = zoom === 1;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    zoomOut.disabled = zoom === ZOOMS[0]; zoomIn.disabled = zoom === ZOOMS[ZOOMS.length - 1];
  };
  function setZoom(z: number, about?: Pt) {
    const v = view();
    const c = about ?? { x: v.x0 + v.w / 2, y: v.y0 + v.h / 2 };
    zoom = z; zc = c;
    const n = view(); zc = { x: n.x0 + n.w / 2, y: n.y0 + n.h / 2 };   // keep the centre inside the picture
    toBars(); dirty = true;
  }
  const stepZoom = (d: number, about?: Pt) => {
    const i = ZOOMS.findIndex((z) => z >= zoom);
    setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? ZOOMS.length - 1 : i) + d))], about);
  };
  zoomOut.onclick = () => stepZoom(-1); zoomIn.onclick = () => stepZoom(1); zoomFit.onclick = () => setZoom(1); zoomLabel.ondblclick = () => setZoom(1);
  hbar.oninput = fromBars; vbar.oninput = fromBars;
  toBars();

  // ---------- layers on the picture: handles, dragging, painting and masking ----------
  // the handles and their maths are shared with EDIT and CAPTION (src/ui/transform.ts)
  let ldrag: Xf.Drag | { kind: 'stroke' } | null = null;
  const D = (p: Pt) => ({ x: p.x * PA, y: p.y });            // stored pixels -> square (display) units, for turning and sizing
  const U = (p: Pt) => ({ x: p.x / PA, y: p.y });
  const rotOff = () => 34 / (SY * zoom);
  /** the handles the chosen tool shows, in stored pixels */
  const handles = (L: Ly.Layer): Xf.Handle[] => (ltool === 'paint' ? [] : Xf.handles(L, ltool, PA, rotOff()));
  const near = (a: Pt, b: Pt) => { const ca = toCanvas(a), cb = toCanvas(b); return Math.hypot(ca.x - cb.x, ca.y - cb.y) < 22; };
  const inside = Xf.inside;
  /** Fix 1: what a press on the picture will act on, in plain words */
  function targetText() {
    const L = selLayer();
    if (selTool !== 'off') return `Selecting (${selTool === 'box' ? 'drag a box' : 'draw round it'})`;
    if (!L) return `Working on: the picture${picLocked ? ' (locked)' : ''}${stenOn ? ', stencil on' : ''}${selPoly ? ', inside the selection' : ''}`;
    if (ltool === 'paint' && mode !== 'PAINTING' && mode !== 'GRAPHICS') return `Working on: the picture (${mode === 'PASTEUP' ? 'cut-outs see the layers; stick and smear go on the picture, "to layer" makes a layer' : 'this menu works on the picture'})`;
    if (ltool === 'paint') return `${mode === 'PAINTING' ? 'Painting on' : mode === 'GRAPHICS' ? 'Drawing on' : 'Working on'}: ${L.name}, its ${lpaint === 'mask' || (mode === 'GRAPHICS' && bucket === 'keyout') ? 'mask' : 'picture'}${selPoly ? ', inside the selection' : ''}`;
    return `${({ move: 'Moving / sizing', rotate: 'Turning', skew: 'Skewing', persp: 'Perspective', warp: 'Warping', crop: 'Cropping', paint: '' } as Record<LTool, string>)[ltool]}: ${L.name}`;
  }
  /** Fix 1: when a press would do nothing, why, and the one-click fix */
  function blocked(): { msg: string; fix: string; act: () => void } | null {
    const L = selLayer();
    if (L) {
      if (L.locked) return { msg: `"${L.name}" is locked.`, fix: 'unlock it', act: () => { L.locked = false; } };
      if (!L.visible) return { msg: `"${L.name}" is hidden.`, fix: 'show it', act: () => { L.visible = true; dirty = true; } };
      if (L.opacity <= 0) return { msg: `"${L.name}" is at 0 % opacity.`, fix: 'make it solid', act: () => { L.opacity = 100; dirty = true; } };
      if (ltool === 'paint' && L.kind === 'text' && lpaint === 'pixels' && eraser === 'off') return { msg: 'Text stays editable, so its letters can\'t be painted.', fix: 'paint its mask', act: () => { lpaint = 'mask'; } };
      return null;
    }
    if (picLocked && mode !== 'LIBRARY') return { msg: 'The picture is locked.', fix: 'unlock it', act: () => { picLocked = false; } };
    return null;
  }
  /** a press on the picture while a layer is chosen. True = the layers dealt with it. */
  function layerDown(_s: Pt, p: Pt, e: PointerEvent): boolean {
    const L = selLayer();
    if (!L) return false;
    if (drawSten && mode === 'PAINTING') return false;   // DRAW STEN paints the stencil, whatever layer is chosen
    const B = blocked();
    if (B) { say(`${B.msg} Nothing was changed: "${B.fix}" in the Layers box sorts it.`); return true; }
    if (ltool === 'paint') return mode === 'GRAPHICS' ? layerGraphics(L, p) : mode === 'PAINTING' ? layerStroke(L, p, e) : false;   // cut-outs, sticking and animation work on the picture
    const h = handles(L).find((h) => near(h.at, p));
    const begin = (kind: Xf.DragKind, i: number, layer: Ly.Layer) => { snap(); ldrag = Xf.startDrag(layer, kind, i, p); };
    if (h) { begin(h.kind, h.i, L); return true; }
    if (inside(L, p)) { begin(ltool === 'rotate' ? 'rot' : 'move', 0, L); return true; }
    const other = [...layers].reverse().find((o) => o.visible && o !== L && inside(o, p));
    if (other) { sel = other.id; say(`Working on "${other.name}".`); begin('move', 0, other); return true; }
    return true;   // a press beside the layer does nothing (touch "the picture" in Layers to paint on the picture again)
  }
  function layerMove(p: Pt, e: PointerEvent): boolean {
    if (!ldrag) return false;
    const L = selLayer(); if (!L) { ldrag = null; return false; }
    if (ldrag.kind === 'stroke') return false;   // the brush stroke carries on through the normal stroke code
    const turned = Xf.dragTo(L, ldrag, p, { aspect: PA, lock: aspectLock !== e.shiftKey, shift: e.shiftKey });
    if (turned !== undefined) say(`Turned ${turned}°${e.shiftKey ? ' (15° steps)' : ' (Shift: 15° steps)'}.`);
    L.ver = Ly.nv();
    return true;
  }
  function layerUp(): boolean {
    if (!ldrag) return false;
    const d = ldrag; ldrag = null;
    if (d.kind === 'stroke') return false;
    const L = selLayer();   // a press that moved nothing leaves no step in History
    if (L && !Xf.dragChanged(L, d)) hist.drop();
    dirty = true; return true;
  }
  /** painting, erasing (hides through the layer's mask) or restoring (shows it again) on the chosen layer */
  function layerStroke(L: Ly.Layer, p: Pt, e: PointerEvent): boolean {
    const b = brushFor(e);
    // on its picture: brushes paint, erase hides through the mask (nothing is lost), restore shows again.
    // on its mask: brushes hide, erase and restore show again.
    const target: 'hide' | 'show' | 'paint' = lpaint === 'mask' ? (b.erase ? 'show' : 'hide') : b.erase === clean ? 'hide' : b.erase ? 'show' : 'paint';
    if (target === 'paint' && L.kind === 'text') { say('Text stays editable, so its letters can\'t be painted. Switch to "paint the mask" to hide parts, or "make picture" to turn it into pixels.'); return true; }
    snap(`${target === 'paint' ? 'Painted on' : target === 'hide' ? 'Hid part of' : 'Showed part of'} ${L.name}`);
    if (target === 'paint') L.src = Ly.fresh(L.src); else L.mask = Ly.fresh(L.mask);   // undo keeps the old pixels
    const clip = selClip(L, target === 'paint' ? L.src : L.mask);
    ldrag = { kind: 'stroke' };
    const hard = (brush.hardness ?? HARDNESS[brush.style]) / 100, dens = (brush.density ?? 100) / 100, col = colourHex();
    stroke = new Stroke((x, y, pr) => {
      const { u, v } = Ly.unmap(L, { x, y });
      const r = brush.size / 2 * Ly.srcPerLine(L, u, v);
      const a = brush.style === 'airbrush' ? S.airbrushFlow * Math.max(0.05, pr) * dens
        : brush.style === 'solid' || target !== 'paint' ? dens : Math.min(1, strength(pr) * 1.15) * dens;
      Ly.layerDab(L, target, u, v, r, hard, a, col, clip);
      viewDirty = true;
    }, b);
    stroke.start(p.x, p.y, pressure(e));
    return true;
  }
  /** the selection's outline, black and white dashes (screen only) */
  function drawSelection() {
    const P = selDraft ? (selTool === 'box' && selDraft.length === 2 ? [selDraft[0], { x: selDraft[1].x, y: selDraft[0].y }, selDraft[1], { x: selDraft[0].x, y: selDraft[1].y }] : selDraft) : selPoly;
    if (!P || P.length < 2) return;
    g.save(); g.beginPath(); P.map(toCanvas).forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); if (!selDraft || selTool === 'box') g.closePath();
    g.lineWidth = 2; g.strokeStyle = '#000'; g.setLineDash([]); g.stroke();
    g.strokeStyle = '#fff'; g.setLineDash([8, 8]); g.stroke(); g.restore();
  }
  /** GRAPHICS on the chosen layer: fill, grad fill and key out work on its own pixels (key out hides through its mask,
   *  so nothing is lost); shapes are drawn on it. All stay inside the selection when there is one. */
  function layerGraphics(L: Ly.Layer, p0: Pt): boolean {
    const toSrc = (q: Pt) => { const { u, v } = Ly.unmap(L, q); return { x: u * L.src.width, y: v * L.src.height }; };
    if (bucket !== 'off') {
      if (bucket === 'grad' && !gradA) { gradA = { p: p0, area: null }; say('Now touch where the shade ends.'); return true; }
      const s0 = toSrc(bucket === 'grad' ? gradA!.p : p0), A = Ly.floodSrc(L, s0.x, s0.y, fillTol);
      if (!A) { gradA = null; say(`That's outside "${L.name}". Touch inside it, or touch "Picture" in Layers to fill the picture.`); return true; }
      snap(`${bucket === 'grad' ? 'Gradient fill' : bucket === 'keyout' ? 'Keyed out part of' : 'Filled'} ${bucket === 'grad' || bucket === 'keyout' ? '' : 'on '}${L.name}`.replace('  ', ' '));
      if (bucket === 'keyout') { L.mask = Ly.fresh(L.mask); Ly.applyArea(L.mask, A, 'hide', selClip(L, L.mask)); }
      else {
        const rgb = (h: string): [number, number, number] => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
        const c1 = rgb(colourHex());
        let col: (x: number, y: number) => [number, number, number] = () => c1;
        if (bucket === 'grad') {
          const a = s0, b = toSrc(p0), c0 = rgb(yccToHex(gradFrom)), dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
          col = (x, y) => { const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2)); return [0, 1, 2].map((i) => Math.round(c0[i] + (c1[i] - c0[i]) * t + Math.random() - 0.5)) as [number, number, number]; };
          gradA = null;
        }
        L.src = Ly.fresh(L.src); Ly.applyArea(L.src, A, col, selClip(L, L.src));
      }
      L.ver = Ly.nv(); dirty = true;
      say(bucket === 'keyout' ? `Hidden through "${L.name}"'s mask ("show all of it" brings it back).` : `Done on "${L.name}".`);
      return true;
    }
    if (L.kind === 'text') { say('Text stays editable, so shapes can\'t go on it. Draw them on a new layer, or "make picture" first.'); return true; }
    const p = constrain(p0, shapeA, gridOn ? gridSize : 0, straight);
    if (!shapeA) { shapeA = p; return true; }
    if (shape === 'lines' && Math.hypot((p.x - shapeA.x) * PA, p.y - shapeA.y) < 3) { shapeA = null; return true; }
    snap(`Drew a ${shape} on ${L.name}`);
    const pts = outline(shape, shapeA, p), mid = { x: (shapeA.x + p.x) / 2, y: (shapeA.y + p.y) / 2 }, m = Ly.unmap(L, mid);
    L.src = Ly.fresh(L.src);
    Ly.drawPath(L, L.src, pts, colourHex(), brush.size * Ly.srcPerLine(L, m.u, m.v), filled && shape !== 'line' && shape !== 'lines', selClip(L, L.src));
    L.ver = Ly.nv(); dirty = true;
    shapeA = shape === 'lines' ? p : null;
    return true;
  }
  /** the chosen layer's outline and handles (screen only) */
  function drawHandles() {
    const L = selLayer(); if (!L || mode === 'LIBRARY' && browse) return;
    const M = Ly.mapper(L);
    const path = (u0: number, v0: number, u1: number, v1: number, dash: number[], col: string) => {
      g.save(); g.strokeStyle = col; g.lineWidth = 2; g.setLineDash(dash); g.beginPath();
      const N = L.warped || ltool === 'persp' ? 24 : 1;
      const edge = (a: [number, number], b: [number, number], first: boolean) => {
        for (let k = 0; k <= N; k++) { const q = toCanvas(M(a[0] + (b[0] - a[0]) * k / N, a[1] + (b[1] - a[1]) * k / N)); if (first && k === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); }
      };
      edge([u0, v0], [u1, v0], true); edge([u1, v0], [u1, v1], false); edge([u1, v1], [u0, v1], false); edge([u0, v1], [u0, v0], false);
      g.closePath(); g.stroke(); g.restore();
    };
    const { l, t, r, b } = L.crop;
    if (ltool === 'crop') path(0, 0, 1, 1, [6, 6], 'rgba(255,255,255,.5)');
    path(l, t, r, b, ltool === 'paint' ? [10, 6] : [], ltool === 'paint' ? 'rgba(255,255,255,.6)' : '#29a3ff');
    if (ltool === 'paint') return;
    if (ltool === 'warp') {       // the warp net
      g.save(); g.strokeStyle = 'rgba(41,163,255,.7)'; g.lineWidth = 1.5;
      for (let j = 0; j < 4; j++) { g.beginPath(); for (let i = 0; i < 4; i++) { const q = toCanvas(L.pts[j * 4 + i]); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); } g.stroke(); }
      for (let i = 0; i < 4; i++) { g.beginPath(); for (let j = 0; j < 4; j++) { const q = toCanvas(L.pts[j * 4 + i]); if (j) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); } g.stroke(); }
      g.restore();
    }
    const hs = handles(L);
    if (ltool === 'move' || ltool === 'rotate') {
      const c = Ly.corners(L), top = toCanvas({ x: (c[0].x + c[1].x) / 2, y: (c[0].y + c[1].y) / 2 }), rh = toCanvas(hs.find((h) => h.kind === 'rot')!.at);
      g.save(); g.strokeStyle = '#29a3ff'; g.lineWidth = 2; g.beginPath(); g.moveTo(top.x, top.y); g.lineTo(rh.x, rh.y); g.stroke(); g.restore();
    }
    for (const h of hs) {
      const q = toCanvas(h.at);
      g.save(); g.fillStyle = '#fff'; g.strokeStyle = '#0a246a'; g.lineWidth = 2;
      if (h.kind === 'rot') { g.beginPath(); g.arc(q.x, q.y, 8, 0, Math.PI * 2); g.fill(); g.stroke(); }
      else g.fillRect(q.x - 7, q.y - 7, 14, 14), g.strokeRect(q.x - 7, q.y - 7, 14, 14);
      g.restore();
    }
  }

  // ---------- making layers ----------
  function addLayer(L: Ly.Layer) { snap(`Added ${L.name}`); layers.push(L); sel = L.id; ltool = 'move'; dirty = true; syncPanels(true); }
  function addPictureLayer() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = () => {
      const f = inp.files?.[0]; if (!f) return;
      const im = new Image();
      im.onload = () => {
        const s = Math.min(1, Ly.MAX_SRC / Math.max(im.naturalWidth, im.naturalHeight));
        const c = canvas(Math.round(im.naturalWidth * s), Math.round(im.naturalHeight * s));
        const cg = c.getContext('2d')!; cg.imageSmoothingQuality = 'high'; cg.drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(im.src);
        addLayer(Ly.newLayer('image', c, uniqueName(`Photo: ${f.name.replace(/\.[^.]+$/, '')}`)));
        say('Picture added as a layer. Drag it, pull the handles to size it, or pick rotate, skew, perspective, warp or crop.');
      };
      im.src = URL.createObjectURL(f);
    };
    inp.click();
  }
  /** set a text layer's type again (keeps its place, turn and mask; the size follows the new type) */
  function retext(L: Ly.Layer) {
    const t = L.text!; const m = setText(t.text || ' ', { face: t.face, height: t.height, kern: t.kern, space: t.space });
    if (!m) return;
    if (!L.named) L.name = `Text: ${(t.text.trim() || '(empty)').slice(0, 24)}`;
    const src = styled(m, t.fill, t.edge, t.edgeColour, t.edgeSize, t.edgeDir);
    // the type canvas is in stored pixels; layers keep square pixels, so widen it by the pixel shape
    const sq = canvas(Math.max(1, Math.round(src.width * PA)), src.height); sq.getContext('2d')!.drawImage(src, 0, 0, sq.width, sq.height);
    const ow = L.src.width, oh = L.src.height;
    const mask = Ly.makeMask(sq.width, sq.height); mask.getContext('2d')!.drawImage(L.mask, 0, 0, sq.width, sq.height);
    L.src = sq; L.mask = mask;
    if (L.pts.length && (ow !== sq.width || oh !== sq.height)) {   // grow or shrink about the middle, along its own sides
      const sx = sq.width / ow, sy = sq.height / oh, Q = Ly.corners(L).map(D), c = D(Ly.centre(L));
      const ex = { x: (Q[1].x - Q[0].x), y: (Q[1].y - Q[0].y) }, ey = { x: (Q[3].x - Q[0].x), y: (Q[3].y - Q[0].y) };
      const det = ex.x * ey.y - ex.y * ey.x || 1e-9;
      L.pts = L.pts.map((q) => { const v = D(q), dx = v.x - c.x, dy = v.y - c.y, a = (dx * ey.y - dy * ey.x) / det, b = (ex.x * dy - ex.y * dx) / det;
        return U({ x: c.x + sx * a * ex.x + sy * b * ey.x, y: c.y + sx * a * ex.y + sy * b * ey.y }); });
    }
    L.ver = Ly.nv();
  }
  async function addTextLayer() {
    await loadFonts();
    const t: Ly.TextLook = { text: 'TEXT', face: ts.face, height: Math.max(ts.height, 44), kern: ts.kern, space: ts.space, fill: colourHex(), edge: 'solid', edgeColour: '#000000', edgeSize: 4, edgeDir: 0 };
    const L = Ly.newLayer('text', canvas(1, 1), 'Text: TEXT'); L.text = t; L.pts = [];
    retext(L); Ly.fitLayer(L, 1);
    // type comes in at its own size (fitLayer only shrinks); put it in the middle
    addLayer(L); say('Text layer added. Type in the Text layer box; it stays editable.');
  }
  /** fix 14: layers name themselves ("Photo: pint", "Text: CLOSEDOWN", "Paint 2"), never "Layer 1 copy 3" */
  function uniqueName(base: string) {
    const names = new Set(layers.map((l) => l.name));
    if (!names.has(base) && base !== 'Paint') return base;
    for (let n = base === 'Paint' ? 1 : 2; ; n++) if (!names.has(`${base} ${n}`)) return `${base} ${n}`;
  }
  function flipLayer(L: Ly.Layer, across: boolean) {
    // the layer's own grid of points is read the other way round: its pixels, mask and crop all come with it
    snap(`Flipped ${L.name} ${across ? 'left to right' : 'upside down'}`);
    const P = L.pts.slice();
    L.pts = P.map((_, k) => { const i = k % 4, j = (k / 4) | 0; return across ? P[j * 4 + (3 - i)] : P[(3 - j) * 4 + i]; });
    L.ver = Ly.nv(); dirty = true;
  }
  type Align = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';
  /** the part of a layer you can see (after its crop), as a box in stored pixels */
  function bounds(L: Ly.Layer) {
    const M = Ly.mapper(L), c = L.crop; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i <= 8; i++) for (const [u, v] of [[c.l + (c.r - c.l) * i / 8, c.t], [c.l + (c.r - c.l) * i / 8, c.b], [c.l, c.t + (c.b - c.t) * i / 8], [c.r, c.t + (c.b - c.t) * i / 8]]) {
      const q = M(u, v); x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y);
    }
    return { x0, y0, x1, y1 };
  }
  function shiftLayer(L: Ly.Layer, dx: number, dy: number) { L.pts = L.pts.map((q) => ({ x: q.x + dx, y: q.y + dy })); L.ver = Ly.nv(); }
  function lineUp(how: Align | 'across' | 'down') {
    const list = layers.filter((l) => (l.id === sel || picked.has(l.id)) && !l.locked);
    if (!list.length) return say('Choose a layer first (locked layers stay put).');
    snap(`Lined up ${list.length === 1 ? list[0].name : `${list.length} layers`}`);
    const B = list.map(bounds), A = AREAS[area] ?? AREAS.full;
    const R = list.length === 1 ? { x0: A.x, y0: A.y, x1: A.x + A.w, y1: A.y + A.h }
      : { x0: Math.min(...B.map((b) => b.x0)), y0: Math.min(...B.map((b) => b.y0)), x1: Math.max(...B.map((b) => b.x1)), y1: Math.max(...B.map((b) => b.y1)) };
    const snapX = (b: { x0: number }, dx: number) => Math.round(b.x0 + dx) - b.x0, snapY = (b: { y0: number }, dy: number) => Math.round(b.y0 + dy) - b.y0;
    if (how === 'across' || how === 'down') {
      const ax = how === 'across', idx = list.map((_, i) => i).sort((i, j) => ax ? B[i].x0 + B[i].x1 - B[j].x0 - B[j].x1 : B[i].y0 + B[i].y1 - B[j].y0 - B[j].y1);
      const total = idx.reduce((t, i) => t + (ax ? B[i].x1 - B[i].x0 : B[i].y1 - B[i].y0), 0);
      const gap = ((ax ? R.x1 - R.x0 : R.y1 - R.y0) - total) / (list.length - 1);
      let at = ax ? R.x0 : R.y0;
      for (const i of idx) { const b = B[i]; if (ax) shiftLayer(list[i], snapX(b, at - b.x0), 0); else shiftLayer(list[i], 0, snapY(b, at - b.y0)); at += (ax ? b.x1 - b.x0 : b.y1 - b.y0) + gap; }
    } else list.forEach((L, i) => {
      const b = B[i];
      if (how === 'left') shiftLayer(L, snapX(b, R.x0 - b.x0), 0);
      else if (how === 'right') shiftLayer(L, snapX(b, R.x1 - b.x1), 0);
      else if (how === 'centre') shiftLayer(L, snapX(b, (R.x0 + R.x1 - b.x0 - b.x1) / 2), 0);
      else if (how === 'top') shiftLayer(L, 0, snapY(b, R.y0 - b.y0));
      else if (how === 'bottom') shiftLayer(L, 0, snapY(b, R.y1 - b.y1));
      else shiftLayer(L, 0, snapY(b, (R.y0 + R.y1 - b.y0 - b.y1) / 2));
    });
    dirty = true;
  }
  function moveLayer(L: Ly.Layer, d: number) {
    const i = layers.indexOf(L), j = i + d;
    // the picture is in the stack too: a layer just under it moving up, or just over it moving down, steps past it
    if ((d > 0 && picAt === i + 1) || (d < 0 && picAt === i)) { snap(`Moved ${L.name} ${d > 0 ? 'over' : 'under'} the picture`); picAt += d > 0 ? -1 : 1; dirty = true; return; }
    if (j < 0 || j >= layers.length) return;
    snap(`Moved ${L.name} ${d > 0 ? 'up' : 'down'} the list`); layers.splice(i, 1); layers.splice(j, 0, L); dirty = true;
  }
  function movePicture(d: number) {
    const to = picAt + d; if (to < 0 || to > layers.length) return;
    snap(`Moved the picture ${d > 0 ? 'up' : 'down'} the list`); picAt = to; dirty = true;
  }
  function deleteLayer(L: Ly.Layer) { snap(`Deleted ${L.name}`); if (layers.indexOf(L) < picAt) picAt--; layers = layers.filter((l) => l !== L); Ly.forget(L); sel = null; dirty = true; say(`Deleted "${L.name}" (undo brings it back).`); }
  function flattenAll() {
    if (!layers.length) return say('No layers to flatten.');
    snap('Flattened all layers'); const f = flat(); store.copyFrom(f); layers = []; picAt = 0; sel = null; dirty = true;
    say('Every layer pressed into the picture (undo takes it back).');
  }
  function makePicture(L: Ly.Layer) { snap(`Made ${L.name} a picture`); L.kind = 'image'; L.text = undefined; L.name = L.name.replace(/^Text: /, 'Picture: '); L.named = true; L.ver = Ly.nv(); say('Now a picture layer: you can paint on it. The words can\'t be edited any more.'); }

  // ---------- canvas areas (MolkeFKIC, 3 Dec 2026): working areas inside the same 720 x 576 frame ----------
  const AREAS = S.canvasAreas as Record<string, { label: string; x: number; y: number; w: number; h: number }>;
  let area = 'full';
  try { const a = localStorage.getItem('fkic.paintArea'); if (a && AREAS[a]) area = a; } catch { /* */ }
  function drawArea() {
    const A = AREAS[area]; if (!A || area === 'full') return;
    const a = toCanvas({ x: A.x, y: A.y }), b = toCanvas({ x: A.x + A.w, y: A.y + A.h });
    g.save(); g.fillStyle = 'rgba(0,0,0,.55)';
    g.beginPath(); g.rect(0, 0, DW, DH); g.rect(a.x, a.y, b.x - a.x, b.y - a.y); g.fill('evenodd');
    g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 2; g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); g.restore();
  }
  /** an export cut to the working area (the frame store's own pixels, nothing resampled) */
  function cropArea(img: ImageData) {
    const A = AREAS[area]; if (!A || area === 'full') return img;
    const out = new ImageData(A.w, A.h);
    for (let y = 0; y < A.h; y++) out.data.set(img.data.subarray(((A.y + y) * PW + A.x) * 4, ((A.y + y) * PW + A.x + A.w) * 4), y * A.w * 4);
    return out;
  }

  // ---------- the keyboard ----------
  window.addEventListener('keydown', (e) => {
    if (!root.isConnected || root.hidden) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); doRedo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); return; }
    if (typing) {
      if (e.key === 'Enter') { void endTyping(); e.preventDefault(); }
      else if (e.key === 'Backspace') { text = text.slice(0, -1); markLook(); e.preventDefault(); }
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { typeChar(e.key); e.preventDefault(); }
      dirty = true; return;
    }
    const k = e.key;
    if (k === ' ') { e.preventDefault(); if (!spaceHeld) { spaceHeld = true; screen.style.cursor = 'grab'; } return; }
    const Lk = selLayer();
    if (Lk && k.startsWith('Arrow')) {   // fix 16: arrows nudge the chosen layer 1 pixel / line; Shift: nudgeBig (settings.json)
      e.preventDefault();
      if (Lk.locked) return say(`"${Lk.name}" is locked.`);
      const n = e.shiftKey ? S.nudgeBig : 1;
      snapOnce(`Nudged ${Lk.name}`);
      shiftLayer(Lk, k === 'ArrowLeft' ? -n : k === 'ArrowRight' ? n : 0, k === 'ArrowUp' ? -n : k === 'ArrowDown' ? n : 0);
      lastInput = performance.now(); viewDirty = true; return;
    }
    if (Lk && (k === 'Delete' || k === 'Backspace')) { e.preventDefault(); deleteLayer(Lk); return; }
    if (k === 'e' || k === 'E') setEraser('erase');
    else if (k === 'Escape') { if (!shapeA && !gradA && !lasso && !pickArmed && (selPoly || selTool !== 'off')) { setSel(null); selTool = 'off'; syncPanels(true); } shapeA = null; gradA = null; lasso = null; pickArmed = false; }
    else if (k === '+' || k === '=') stepZoom(1, hover ?? undefined);
    else if (k === '-' || k === '_') stepZoom(-1, hover ?? undefined);
    else if (/^[1-5]$/.test(k)) { sizeIdx = Number(k) - 1; brush.size = S.brushSizes[sizeIdx]; say(`Brush size ${k}.`); }
    else if (cut && (k === '[' || k === ']')) cut.scale = Math.max(0.05, cut.scale * (k === ']' ? 1.05 : 1 / 1.05));
    else if (!cut && (k === '[' || k === ']')) setVal('bsize', brush.size + (k === ']' ? 1 : -1) * Math.max(1, Math.round(brush.size * 0.1)));
    else if (cut && (k === ',' || k === '.')) cut.angle = (cut.angle + (k === '.' ? 1 : -1) + 360) % 360;
    else return;
    dirty = true;
  });

  window.addEventListener('keyup', (e) => { if (e.key === ' ' && spaceHeld) { spaceHeld = false; screen.style.cursor = ''; } });

  // start on a clean black picture
  store.fill(hexToYcc('#000000'), 0); restore = store.clone();
  void loadFonts().then(() => { dirty = true; });
  // the screen loop runs only while PAINT is showing (another tab showing: it stops; refresh() starts it again)
  let ticking = false;
  const tick = () => { if (!root.getClientRects().length) { ticking = false; return; } render(); requestAnimationFrame(tick); };
  const wake = () => { if (!ticking) { ticking = true; requestAnimationFrame(tick); } };
  wake();
  return {
    refresh() { dirty = true; wake(); },
    // for test scripts
    flat,
    test: { store, brush, dab: (x: number, y: number, p: number) => { dab(store, brush, x, y, p, protect); dirty = true; },
      setStyle: (s: Style) => { brush.style = s; }, setColour: (hex: string) => { brush.colour = hexToYcc(hex); },
      setMode: (m: Mode) => { mode = m; dirty = true; },
      layers: () => layers, sel: () => sel, frames: () => frameMs.slice(), clearFrames: () => { frameMs.length = 0; },
      zoom: (z: number) => setZoom(z),
      pictureAt: () => picAt, movePicture: (d: number) => movePicture(d), moveLayerBy: (i: number, d: number) => moveLayer(layers[i], d),
      /** a frame-sized layer filled with one colour, on top of the stack */
      addSolid: (hex: string) => { const L = Ly.blankLayer('Test'); const g = L.src.getContext('2d')!; g.fillStyle = hex; g.fillRect(0, 0, L.src.width, L.src.height); L.ver = Ly.nv(); addLayer(L); },
      clearAll: (key: number) => { store.fill(hexToYcc('#0000ff'), key); layers = []; picAt = 0; sel = null; dirty = true; syncPanels(true); },
      flatPx: (x: number, y: number) => { const b = new Uint8ClampedArray(PW * PH * 4); flat().toRGBA(b); const i = (y * PW + x) * 4; return [b[i], b[i + 1], b[i + 2]]; },
      storePx: (x: number, y: number) => { const b = new Uint8ClampedArray(PW * PH * 4); store.toRGBA(b); const i = (y * PW + x) * 4; return [b[i], b[i + 1], b[i + 2]]; } },
  };
}

/** Bilinear resample for the game export (export contract: paint frames are resampled bilinear). */
function bilinear(src: ImageData, w: number, h: number) {
  const out = new ImageData(w, h), s = src.data, o = out.data;
  const sx = src.width / w, sy = src.height / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, (y + 0.5) * sy - 0.5), y0 = Math.floor(fy), y1 = Math.min(src.height - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, (x + 0.5) * sx - 0.5), x0 = Math.floor(fx), x1 = Math.min(src.width - 1, x0 + 1), tx = fx - x0;
      for (let c = 0; c < 4; c++) {
        const a = s[(y0 * src.width + x0) * 4 + c], b = s[(y0 * src.width + x1) * 4 + c];
        const d = s[(y1 * src.width + x0) * 4 + c], e = s[(y1 * src.width + x1) * 4 + c];
        o[(y * w + x) * 4 + c] = (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty;
      }
    }
  }
  return out;
}
export type { YCC };
