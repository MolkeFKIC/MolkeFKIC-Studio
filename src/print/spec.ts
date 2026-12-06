// PRINT LAB: the spec table (docs/print-lab-spec.json) is where every number comes from. The engine asks for rows
// with spec(id); tools/check-print-spec.mjs fails the build if an id the engine asks for isn't in the table.
import table from '../../docs/print-lab-spec.json';

export interface Row {
  id: string; group: string; parameter: string; value: unknown; unit: string | null; sources: string[];
  confidence: 'H' | 'M' | 'L'; stand_in: boolean; stand_in_reason?: string; note?: string; years?: [number, number];
  values?: Record<string, unknown>;
}
const rows = new Map<string, Row>((table.params as unknown as Row[]).map((r) => [r.id, r]));
const sources = table.sources as unknown as Record<string, { title: string; url: string | null }>;

export function spec(id: string): Row {
  const r = rows.get(id);
  if (!r) throw new Error(`Print Lab spec has no row ${id}`);
  return r;
}
export const num = (id: string) => spec(id).value as number;
export const vals = <T = Record<string, unknown>>(id: string) => spec(id).values as T;
export const allRows = () => [...rows.values()];

/** One line for a hover tip: what the number is, where it came from, and whether it's a stand-in. */
export function describe(id: string): string {
  const r = spec(id);
  const src = r.sources.map((s) => sources[s]?.title ?? s).join('; ');
  return `${r.parameter}. ${r.stand_in ? `STAND-IN (${r.confidence}): ${r.stand_in_reason}` : `Source (${r.confidence}): ${src}`}${r.note ? ` ${r.note}` : ''}`;
}
