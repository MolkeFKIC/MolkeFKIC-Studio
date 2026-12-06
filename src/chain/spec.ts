// TV Chain: reading numbers out of docs/tv-chain-spec.json (the M0 spec table) so no stage retypes a value.
// Every control in the app names the spec row it came from; `describe` turns that row into a tooltip line.

export interface SpecParam {
  id: string; stage: string; parameter: string;
  value: unknown; min: number | null; max: number | null; unit: string;
  values: Record<string, unknown>; equation: string | null;
  sources: string[]; confidence: string; stand_in: boolean; stand_in_reason: string | null;
  derived: boolean; status: string;
}
export interface SpecProposal { gap: number; id: string; text: string; sources: string[] }
export interface Spec {
  version: string | number; updated: string;
  params: SpecParam[]; proposals: SpecProposal[];
  stages: Record<string, string>;
  /** only on a copy made by "Use my edited table" (extras/specedit.ts): what differs from the shipped table */
  edits?: { id: string; key: string; shipped: number; yours: number; note: string }[];
}

export class SpecTable {
  private byId = new Map<string, SpecParam>();
  constructor(readonly spec: Spec) { for (const p of spec.params) this.byId.set(p.id, p); }
  /** The row, or an error naming the missing id (a typo here must never fall back to a made-up number). */
  row(id: string): SpecParam {
    const p = this.byId.get(id);
    if (!p) throw new Error(`TV Chain spec has no row "${id}". Check docs/tv-chain-spec.json.`);
    return p;
  }
  num(id: string): number {
    const v = this.row(id).value;
    if (typeof v !== 'number') throw new Error(`Spec row "${id}" has no single number (it is ${JSON.stringify(v)}).`);
    return v;
  }
  /** A named number from the row's `values`, e.g. v('H.u_v_low_pass', 'pass_mhz'). */
  v(id: string, key: string): number {
    const x = this.row(id).values?.[key];
    if (typeof x !== 'number') throw new Error(`Spec row "${id}" has no number "${key}".`);
    return x;
  }
  arr(id: string, key: string): number[] {
    const x = this.row(id).values?.[key];
    if (!Array.isArray(x)) throw new Error(`Spec row "${id}" has no list "${key}".`);
    return x as number[];
  }
  proposal(gap: number): SpecProposal | undefined { return this.spec.proposals.find((p) => p.gap === gap); }
  /** One line for a tooltip: what the number is, how sure we are, and where it came from. */
  describe(id: string): string {
    const p = this.row(id);
    const conf = { H: 'high', M: 'medium', L: 'low' }[p.confidence] ?? p.confidence;
    const val = p.value !== null && p.value !== undefined ? `${p.value}${p.unit ? ' ' + p.unit : ''}` : '';
    const range = p.min !== null || p.max !== null ? ` (range ${p.min ?? '?'} to ${p.max ?? '?'})` : '';
    return `${p.parameter}${val ? ': ' + val : ''}${range}. Confidence ${conf}.` +
      `${p.stand_in ? ' STAND-IN (no period source yet).' : ''}${p.derived ? ' Derived.' : ''}` +
      ` Sources: ${p.sources.join(', ') || 'none'}. Spec row ${p.id}.`;
  }
}
