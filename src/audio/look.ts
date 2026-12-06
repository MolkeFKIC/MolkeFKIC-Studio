// AUDIO tab: the settings of one sound path (an "audio look"), the presets, and the spec table they read.
// Every number the engine uses comes from docs/audio-chain-spec.json through `aspec`, never typed here.
import specJson from '../../docs/audio-chain-spec.json';

interface Row {
  id: string; stage: string; parameter: string; value: unknown; min: number | null; max: number | null; unit: string;
  values: Record<string, unknown>; sources: string[]; confidence: string; stand_in: boolean; stand_in_reason?: string; gap?: string;
  derived?: boolean;
}
const rows = new Map<string, Row>();
for (const p of (specJson as unknown as { params: Row[] }).params) rows.set(p.id, p);
export const STAGES = (specJson as unknown as { stages: Record<string, string> }).stages;

export const aspec = {
  row(id: string): Row { const r = rows.get(id); if (!r) throw new Error(`Audio spec has no row "${id}". Check docs/audio-chain-spec.json.`); return r; },
  num(id: string): number { const v = this.row(id).value; if (typeof v !== 'number') throw new Error(`Audio spec row "${id}" has no single number.`); return v; },
  v(id: string, key: string): number { const x = this.row(id).values?.[key]; if (typeof x !== 'number') throw new Error(`Audio spec row "${id}" has no number "${key}".`); return x; },
  /** One line for a tooltip: what, how sure, where from, and STAND-IN when it is one. */
  describe(id: string): string {
    const p = this.row(id);
    const conf = ({ H: 'high', M: 'medium', L: 'low' } as Record<string, string>)[p.confidence] ?? p.confidence;
    const val = typeof p.value === 'number' ? `: ${p.value}${p.unit ? ' ' + p.unit : ''}` : '';
    return `${p.parameter}${val}. Confidence ${conf}.${p.stand_in ? ` STAND-IN (${p.stand_in_reason} Gap ${p.gap}.)` : ''}` +
      `${p.derived ? ' Derived.' : ''} Sources: ${p.sources.join(', ') || 'none'}. Spec row ${p.id}.`;
  },
};

export type StudioTape = 'none' | 'linear' | 'afm';
export type Transmit = 'line' | 'fm' | 'nicam';
export type Reception = 'good' | 'average' | 'fringe';
export type Vcr = 'none' | 'linear-sp' | 'linear-lp' | 'hifi';
export type SetOut = 'line' | 'tv';

export interface AudioLook {
  v: 1;
  name: string;
  inputGainDb: number;     // SA: your file into the desk
  tape: StudioTape;        // SB: studio VT (Betacam SP) linear or AFM track
  generations: number;     // SB: copies
  transmit: Transmit;      // SC / SD: line out (no transmitter), FM mono, NICAM stereo
  limiter: boolean;        // SC: the transmitter's programme limiter
  reception: Reception;    // SE: off-air S/N
  buzz: boolean;           // SE: intercarrier buzz (FM sets)
  vcr: Vcr;                // SF: home VCR
  set: SetOut;             // SG: through the TV set's loudspeaker(s), or line out
  outputGainDb: number;    // SG: the WAV you export
  year: number;            // era: NICAM only from SD.first_year
  seed: number;            // hiss and flutter pattern (same seed, same file)
}

export const LOOK_DEFAULT: AudioLook = {
  v: 1, name: 'Home TV, mono FM', inputGainDb: aspec.num('SA.input_gain'), tape: 'linear', generations: aspec.num('SB.generations'),
  transmit: 'fm', limiter: true, reception: 'good', buzz: true, vcr: 'none', set: 'tv', outputGainDb: aspec.num('SG.output_gain'), year: 1990, seed: 1,
};
const L = (o: Partial<AudioLook>): AudioLook => ({ ...LOOK_DEFAULT, ...o });
export const PRESETS: AudioLook[] = [
  L({ name: 'Studio master', transmit: 'line', buzz: false, set: 'line' }),
  L({ name: 'Home TV, mono FM' }),
  L({ name: 'NICAM stereo TV', transmit: 'nicam', buzz: false, year: 1991 }),
  L({ name: 'Off-air VHS (linear SP)', vcr: 'linear-sp' }),
  L({ name: 'Off-air VHS (linear LP)', vcr: 'linear-lp' }),
  L({ name: 'VHS Hi-Fi from NICAM', transmit: 'nicam', buzz: false, vcr: 'hifi', year: 1991 }),
  L({ name: 'Fringe reception', reception: 'fringe' }),
];

/** Fill gaps and clamp a look read from storage or a file, so a bad file can't crash the engine. */
export function cleanLook(x: unknown): AudioLook {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<AudioLook>;
  const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const g = aspec.row('SA.input_gain'), og = aspec.row('SG.output_gain'), gen = aspec.row('SB.generations');
  const D = LOOK_DEFAULT;
  return {
    v: 1, name: typeof o.name === 'string' ? o.name.slice(0, 80) : D.name,
    inputGainDb: num(o.inputGainDb, g.min!, g.max!, D.inputGainDb),
    tape: pick(o.tape, ['none', 'linear', 'afm'] as const, D.tape),
    generations: Math.round(num(o.generations, gen.min!, gen.max!, D.generations)),
    transmit: pick(o.transmit, ['line', 'fm', 'nicam'] as const, D.transmit),
    limiter: typeof o.limiter === 'boolean' ? o.limiter : D.limiter,
    reception: pick(o.reception, ['good', 'average', 'fringe'] as const, D.reception),
    buzz: typeof o.buzz === 'boolean' ? o.buzz : D.buzz,
    vcr: pick(o.vcr, ['none', 'linear-sp', 'linear-lp', 'hifi'] as const, D.vcr),
    set: pick(o.set, ['line', 'tv'] as const, D.set),
    outputGainDb: num(o.outputGainDb, og.min!, og.max!, D.outputGainDb),
    year: Math.round(num(o.year, 1985, 1995, D.year)),
    seed: Math.round(num(o.seed, 1, 999999, D.seed)),
  };
}

/** true when the path ends up mono (FM sound, or a linear VHS track) */
export const isMono = (l: AudioLook) => l.transmit === 'fm' || l.vcr === 'linear-sp' || l.vcr === 'linear-lp';
