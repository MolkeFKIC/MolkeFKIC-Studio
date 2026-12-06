// PAINT tab keys (src/paint/app.ts). Change a line here when a key changes.
import { registerShortcuts } from '../help/shortcuts';

registerShortcuts('paint', [
  { group: 'Painting', keys: '1 – 5', does: 'Pick one of the five brush sizes' },
  { group: 'Painting', keys: '[ / ]', does: 'Brush smaller / bigger (with a cut-out on the pen: shrink / grow the cut-out)' },
  { group: 'Painting', keys: ', / .', does: 'Turn the cut-out on the pen by one degree' },
  { group: 'Painting', keys: 'E', does: 'Erase (touch a painting style to paint again)' },
  { group: 'Painting', keys: 'Esc', does: 'Drop a half-drawn shape, gradient, lasso or selection' },
  { group: 'Layers', keys: 'Arrows', does: 'Nudge the chosen layer one pixel (Shift: a bigger step)', when: 'a layer is chosen' },
  { group: 'Layers', keys: 'Delete / Backspace', does: 'Delete the chosen layer', when: 'a layer is chosen' },
  { group: 'Text', keys: 'Enter', does: 'Finish typing the text', when: 'typing on the picture' },
  { group: 'Text', keys: 'Backspace', does: 'Remove the last letter', when: 'typing on the picture' },
  { group: 'Looking round', keys: '+ / −', does: 'Zoom in / out about the pointer' },
  { group: 'Looking round', keys: 'Mouse wheel', does: 'Zoom (with a cut-out on the pen: Ctrl + wheel)' },
  { group: 'Looking round', keys: 'Space + drag, or middle-drag', does: 'Move round the picture' },
  { group: 'History', keys: 'Ctrl + Z', does: 'Undo' },
  { group: 'History', keys: 'Ctrl + Y / Ctrl + Shift + Z', does: 'Redo' },
]);
