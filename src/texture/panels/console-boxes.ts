// TEXTURE panel, console-boxes
// Owns the boxes of the side console: their order, the four groups, the "Show" dropdown, and which boxes start folded.
// Folding uses the shared dock kit as it is (src/ui/layout.ts): click a box title to fold it, and the kit remembers it.
import { foldByDefault } from '../../ui/layout';
import { Ctx } from './context';
import { autosavePanel } from '../autosave';

/** The groups the "Show" dropdown offers, as box keys in the order they sit in the console. */
const GROUPS: [string, string, (keyof Ctx)[]][] = [
  ['paint', 'Paint', ['setBox', 'toolBox', 'brushBox', 'colourBox', 'layerBox', 'matToolsBox', 'placeBox', 'importBox', 'fxBox']],
  ['look', 'Look and 3D', ['viewBox', 'lightBox', 'modelBox']],
  ['bake', 'Bake and generate', ['genBox', 'bakeBox', 'matBox', 'trimBox', 'atlasBox', 'kitBox', 'eraBox']],
  ['out', 'Output', ['exportBox']],
];
/** Boxes most people open now and then: they start folded until the person unfolds one. */
const START_FOLDED: (keyof Ctx)[] = ['placeBox', 'importBox', 'matToolsBox', 'genBox', 'bakeBox', 'lightBox', 'matBox', 'trimBox', 'atlasBox', 'eraBox', 'kitBox', 'modelBox'];

export function consoleBoxesPanel(tex: Ctx) {
  tex.setBox = tex.box('Texture set');
  tex.toolBox = tex.box('Tools');
  tex.brushBox = tex.box('Brush');
  tex.colourBox = tex.box('Colour and material');
  tex.layerBox = tex.box('Layers');
  tex.placeBox = tex.box('Place picture');
  tex.lightBox = tex.box('Light box');
  tex.matBox = tex.box('Material from a photo');
  tex.trimBox = tex.box('Trim sheet');
  tex.eraBox = tex.box('Era look');
  tex.kitBox = tex.box('Hand-painted kit');
  tex.atlasBox = tex.box('Atlas packer');
  tex.fxBox = tex.box('Effects and generators');
  tex.importBox = tex.box('Import PBR maps and brushes');
  tex.genBox = tex.box('Generators');
  tex.bakeBox = tex.box('Bake from model');
  tex.matToolsBox = tex.box('Materials tools');
  tex.viewBox = tex.box('View');
  tex.modelBox = tex.box('Model and UVs');
  tex.exportBox = tex.box('Export');
  tex.histBox = tex.box('History', 'left');

  const boxOf = (k: keyof Ctx) => tex[k] as HTMLFieldSetElement;
  const title = (fs: HTMLFieldSetElement) => fs.querySelector(':scope > legend')?.textContent?.trim() ?? '';

  // First run on this computer: fold the boxes in START_FOLDED. Once the kit has a saved fold list, it is the person's.
  const key = tex.root.id || 'screen';
  foldByDefault(key, START_FOLDED.map((k) => title(boxOf(k))));

  /** Fold or unfold one box the way a click on its title does, so the kit saves it. */
  const fold = (fs: HTMLFieldSetElement, want: boolean) => {
    if (fs.classList.contains('folded') === want) return;
    const lg = fs.querySelector<HTMLElement>(':scope > legend');
    if (lg && tex.consoleEl.classList.contains('boxhost')) lg.click(); else fs.classList.toggle('folded', want);
  };

  const show = tex.select('Show', [['all', 'All boxes'], ...GROUPS.map(([id, name]) => [id, name] as [string, string])], 'all', (v) => {
    for (const [id, , keys] of GROUPS) for (const k of keys) fold(boxOf(k), v !== 'all' && v !== id);
  }, 'Pick a group to open it and fold the rest. All boxes opens every box.');

  tex.consoleEl.append(show, ...GROUPS.flatMap(([, , keys]) => keys.map(boxOf)), tex.histBox);

  autosavePanel(tex);
}
