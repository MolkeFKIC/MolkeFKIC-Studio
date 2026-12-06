// The TEXTURE panels, in the order they start. Each one fills in its part of the shared Ctx (panels/context.ts).
// Order matters only where a panel uses another panel's value while it starts: widgets first (they build the
// controls), state and viewport before the rest (they make the canvas), the console boxes before the docks.
import { Ctx } from './context';
import { widgetsPanel } from './widgets';
import { statePanel } from './state';
import { viewportPanel } from './viewport';
import { flattenPanel } from './flatten';
import { paintingPanel } from './painting';
import { placePanel } from './place';
import { consoleBoxesPanel } from './console-boxes';
import { dockSetPanel } from './dock-set';
import { toolbarPanel } from './toolbar';
import { layersPanel } from './layers';
import { dockFxPanel } from './dock-fx';
import { dockModelPanel } from './dock-model';
import { dockViewPanel } from './dock-view';
import { exportPanel } from './export';
import { dockLightPanel } from './dock-light';
import { dockMaterialPanel } from './dock-material';
import { dockTrimPanel } from './dock-trim';
import { dockAtlasPanel } from './dock-atlas';
import { dockEraPanel } from './dock-era';
import { dockKitPanel } from './dock-kit';
import { dockHistoryPanel } from './dock-history';
import { paintedPanel } from './painted';
import { importPanel } from './import';
import { generatorsPanel } from './generators';
import { materialsPanel } from './materials';
import { bakePanel } from './bake';

export const PANELS: ((tex: Ctx) => void)[] = [
  widgetsPanel,
  statePanel,
  viewportPanel,
  flattenPanel,
  paintingPanel,
  placePanel,
  consoleBoxesPanel,
  dockSetPanel,
  toolbarPanel,
  paintedPanel,
  importPanel,
  layersPanel,
  dockFxPanel,
  generatorsPanel,
  dockModelPanel,
  dockViewPanel,
  exportPanel,
  dockLightPanel,
  dockMaterialPanel,
  dockTrimPanel,
  dockAtlasPanel,
  dockEraPanel,
  dockKitPanel,
  bakePanel,
  dockHistoryPanel,
  materialsPanel,
];
