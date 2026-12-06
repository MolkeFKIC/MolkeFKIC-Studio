// TEXTURE generators (ticket T9): the shared types. A generator makes one grey pattern, 0..1, that tiles.
// The stored settings (GenSettings) say which generator, its numbers and its colours, so a smart material can
// keep them and make the same pixels again.
import { Param } from '../filters';
import { MapId } from '../set';

export interface GenSpec {
  id: string; name: string; help: string; params: Param[];
  /** w x h values, 0..1. Must tile (wrap at every edge) and use only `p` and `seed`: same input, same pixels. */
  run: (w: number, h: number, p: Record<string, number>, seed: number) => Float32Array;
}
/** The maps a generator layer can write. */
export type GenMap = Extract<MapId, 'color' | 'height' | 'rough' | 'metal' | 'ao'>;
export const GEN_MAPS: GenMap[] = ['color', 'height', 'rough', 'metal', 'ao'];
export interface GenSettings {
  v: 1; gen: string; seed: number; p: Record<string, number>;
  invert: boolean;
  fg: number[]; bg: number[];       // colour map runs from bg (pattern 0) to fg (pattern 1), linear RGB 0..1
  into: GenMap[];                   // maps the layer writes; the grey pattern goes straight into the non-colour ones
}
