// TEXTURE panel, state
// Owns the starting values: UI settings, brushes, the set being painted, History, and saving the work between sessions.
import { EXPORT_DEFAULT } from '../export';
import { knownPreset } from '../export-presets';
import { FILTER_CATS } from '../filters';
import { BRUSHES } from '../library';
import { BRUSH_DEFAULT } from '../brush';
import { fromTemplate, findTemplate, TEMPLATES } from '../templates';
import { Layer, forkSet } from '../set';
import { History } from '../../ui/history';
import { Ctx, MY_BRUSHES, Snap, UI_STORE } from './context';

export function statePanel(tex: Ctx) {
  tex.ui = {
    tool: 'brush', brushId: 'basic/hard-round', fg: [0.55, 0.32, 0.18], bg: [0.1, 0.08, 0.06], emit: [1, 0.6, 0.2],
    height: 0.6, rough: 0.6, metal: 0, ao: 0.4, into: ['color'], shown: 'color', fillMode: 'similar', tolerance: 0.12, contiguous: true,
    gradTo: 'bg', uvWires: true, uvOpacity: 0.6, tiled: false, mirrorX: false, mirrorY: false, onlyIslands: true, lightAngle: 135, lightHeight: 45,
    placeTool: 'move', split: 'split', lighting: 'unlit', lightPower: 1.6, envPower: 0.6, lbAz: 135, lbEl: 40, templateId: 'prop', customW: 1024, customH: 1024, exp: { ...EXPORT_DEFAULT }, filterId: 'gauss', filterP: {}, filterCat: FILTER_CATS[0], brushCat: 'Basic',
  };

  try { const j = JSON.parse(localStorage.getItem(UI_STORE) || '{}'); Object.assign(tex.ui, j); tex.ui.exp = { ...EXPORT_DEFAULT, ...j.exp }; tex.ui.exp.preset = knownPreset(tex.ui.exp.preset); } catch { /* */ }

  tex.saveUi = () => { try { localStorage.setItem(UI_STORE, JSON.stringify(tex.ui)); } catch { /* */ } };

  tex.myBrushes = [];

  try { tex.myBrushes = JSON.parse(localStorage.getItem(MY_BRUSHES) || '[]'); } catch { /* */ }

  tex.allBrushes = () => [...BRUSHES, ...tex.myBrushes];

  tex.brush = { ...(tex.allBrushes().find((b) => b.id === tex.ui.brushId) ?? BRUSH_DEFAULT) };

  tex.s = fromTemplate(findTemplate(tex.ui.templateId) ?? TEMPLATES[0]);

  tex.cur = tex.s.layers[0].id;

  tex.editMask = false;

  tex.model = null;
  tex.islands = null;
  tex.chosen = new Set<number>();
  tex.sel = null;

  tex.uvImg = null;

  tex.floating = null;

  tex.cloneSrc = null;
  tex.cloneOff = null;

  tex.layer = (): Layer => tex.s.layers.find((L) => L.id === tex.cur) ?? tex.s.layers[tex.s.layers.length - 1];

  // ---------- History (shared with PAINT and HOME: src/ui/history.ts) ----------
  tex.hist = new History<Snap>({
    take: (label) => ({ label, set: forkSet(tex.s), cur: tex.cur }),
    put: (sn) => { tex.s = sn.set; tex.cur = sn.cur; tex.dropComp(); tex.refreshAll(); },
    depth: () => 60, say: (m) => tex.status(m),
  });

  tex.step = (label: string) => tex.hist.push(label);
}
