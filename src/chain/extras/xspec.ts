// TV Chain extras: the numbers the M6 extras use, read from docs/tv-chain-extras-spec.json (never from the research
// table's own file, which the extras only read). Same reader as the research table, so tooltips look the same.
import xjson from '../../../docs/tv-chain-extras-spec.json';
import { SpecTable, Spec } from '../spec';

export const xspec = new SpecTable({ ...(xjson as unknown as Spec), proposals: [], stages: {} });
