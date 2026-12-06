// TEXTURE tools: smudge and clone. Both already live in the brush engine (brush.ts); these are the ready-made brushes
// and the copy-from helper the Materials box uses, so the tools work on every map a layer has, not only colour.
import { Brush, BRUSH_DEFAULT } from '../brush';
import { Anchor } from './anchor';

/** Smudge drags the pixels under the brush along the stroke, in every map the layer has. */
export const smudgeBrush = (size = 40, strength = 0.6): Brush => ({ ...BRUSH_DEFAULT, id: 'mat-smudge', name: 'Smudge', cat: 'Materials', tool: 'smudge', size, strength, hard: 0.5, spacing: 0.08 });
/** Clone copies from another spot of the sheet. Set the copy-from spot (Alt+click), then paint. */
export const cloneBrush = (size = 40): Brush => ({ ...BRUSH_DEFAULT, id: 'mat-clone', name: 'Clone', cat: 'Materials', tool: 'clone', size, hard: 0.7, spacing: 0.08 });

/** The offset the brush engine wants: how far the copy-from spot lies from where you start painting. */
export const cloneOffset = (from: Anchor, start: Anchor) => ({ dx: Math.round(start.x - from.x), dy: Math.round(start.y - from.y), all: true });
