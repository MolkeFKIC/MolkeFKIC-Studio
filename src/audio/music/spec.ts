// MUSIC and RADIO: reading numbers out of docs/music-spec.json (the period gear and radio research table), so no
// instrument or effect retypes a value. Same shape and rules as the TV sound table (docs/audio-chain-spec.json).
import specJson from '../../../docs/music-spec.json';

interface Row { id: string; stage: string; parameter: string; value: unknown; unit: string; values: Record<string, unknown>;
  sources: string[]; confidence: string; stand_in: boolean; stand_in_reason?: string; gap?: string; derived?: boolean }
const rows = new Map<string, Row>();
for (const p of (specJson as unknown as { params: Row[] }).params) rows.set(p.id, p);

export const mspec = {
  row(id: string): Row { const r = rows.get(id); if (!r) throw new Error(`Music spec has no row "${id}". Check docs/music-spec.json.`); return r; },
  num(id: string): number { const v = this.row(id).value; if (typeof v !== 'number') throw new Error(`Music spec row "${id}" has no single number.`); return v; },
  v(id: string, key: string): number { const x = this.row(id).values?.[key]; if (typeof x !== 'number') throw new Error(`Music spec row "${id}" has no number "${key}".`); return x; },
  arr(id: string, key: string): number[] { const x = this.row(id).values?.[key]; if (!Array.isArray(x)) throw new Error(`Music spec row "${id}" has no list "${key}".`); return x as number[]; },
  describe(id: string): string {
    const p = this.row(id);
    const conf = ({ H: 'high', M: 'medium', L: 'low' } as Record<string, string>)[p.confidence] ?? p.confidence;
    return `${p.parameter}. Confidence ${conf}.${p.stand_in ? ` STAND-IN (${p.stand_in_reason} Gap ${p.gap}.)` : ''} Sources: ${p.sources.join(', ') || 'none'}. Spec row ${p.id}.`;
  },
};
