// CAMCORDER tab: the numbers it uses, read from docs/camcorder-spec.json (its own file; the TV Chain research
// table is only ever read). Same reader as the research table, so tooltips and the Run Log look the same.
import cjson from '../../docs/camcorder-spec.json';
import { SpecTable, Spec } from '../chain/spec';

export const cspec = new SpecTable({ ...(cjson as unknown as Spec), proposals: [], stages: {} });
/** Every stand-in row, as one line each (shown in the tab and written to the Run Log). */
export const cstandIns = () => (cjson.params as { id: string; parameter: string; stand_in: boolean; stand_in_reason: string | null }[])
  .filter((p) => p.stand_in).map((p) => `${p.parameter} (${p.id}): ${p.stand_in_reason}`);
