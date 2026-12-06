// CAMCORDER tab: the on-screen display as a layout file for the game (Unity), so the game draws the indicators live
// (the clock really runs, REC blinks, the counter counts) instead of playing baked frames. The game's
// CamcorderOsd script (the game project Assets/_Game/Scripts/Camcorder/) draws it with the same rules as osd.ts: the same
// 5 x 7 ROM, dot size, borders, positions and texts. Format: docs/contracts/camcorder-osd-layout-contract.md (shared with
// the game project Docs/Claude/contracts/camcorder-osd-layout-contract.md: change both together).
import { W601, H601 } from '../chain/pal';
import { PIC_X0, PIC_W } from '../chain/camera';
import { ROM, GLYPH_W, GLYPH_H, CELL_W, CELL_H } from './font';
import { cspec } from './cspec';
import { CamSettings, FORMATS, OSD_IDS, styleOf } from './models';
import { maxZoom } from './osd';

export const LAYOUT_FORMAT = 'molkefkic-camcorder-osd-layout';

/** Lists, not maps, so Unity's JsonUtility can read it. */
export function osdLayout(c: CamSettings) {
  const st = styleOf(c.style);
  const tapeMinutes = FORMATS[c.format].minutes * (c.speed === 'LP' && c.format !== 'dv' ? 2 : 1);
  return {
    format: LAYOUT_FORMAT, version: 1,
    gridW: W601, gridH: H601, picX0: PIC_X0, picW: PIC_W,
    dotSamples: cspec.v('CAM.osd_dot', 'samples'), dotLines: cspec.v('CAM.osd_dot', 'lines'),
    glyphW: GLYPH_W, glyphH: GLYPH_H, cellW: CELL_W, cellH: CELL_H,
    camcorder: st.name, badge: FORMATS[c.format].badge,
    edge: c.edge, dateFmt: c.dateFmt, clock: c.clock, seconds: c.seconds,
    dateStart: c.dateStart, clockRuns: c.clockRuns, counterStart: c.counterStart, battery: c.battery,
    tapeMinutes, speed: c.format === 'dv' ? 'SP' : c.speed,
    wb: c.wb, focus: c.focus, eis: c.eis, blc: c.blc,
    opticalZoom: st.zoom, maxZoom: maxZoom(c),
    elements: OSD_IDS.map((id) => ({ id, ...c.osd[id] })),
    glyphs: Object.entries(ROM).map(([ch, rows]) => ({ ch, rows })),
    settings: c,
  };
}
