// HOME COMPUTER tab keys (src/home/ui.ts). Change a line here when a key changes.
import { registerShortcuts } from '../help/shortcuts';

registerShortcuts('home', [
  { group: 'Tools', keys: 'D', does: 'Draw' },
  { group: 'Tools', keys: '.', does: 'Dot' },
  { group: 'Tools', keys: 'V', does: 'Line' },
  { group: 'Tools', keys: 'B / Shift + B', does: 'Box / filled box' },
  { group: 'Tools', keys: 'C / Shift + C', does: 'Circle / filled circle' },
  { group: 'Tools', keys: 'F', does: 'Fill' },
  { group: 'Tools', keys: 'A', does: 'Spray (airbrush)' },
  { group: 'Tools', keys: 'G', does: 'Gradient' },
  { group: 'Tools', keys: ',', does: 'Pick a colour off the picture' },
  { group: 'Tools', keys: 'K', does: 'Brush (a cut-out brush)' },
  { group: 'Tools', keys: 'T', does: 'Text' },
  { group: 'Tools', keys: '[ / ]', does: 'Pen smaller / bigger' },
  { group: 'Frames', keys: '← / →', does: 'Previous / next frame' },
  { group: 'Frames', keys: 'P', does: 'Play / stop the animation' },
  { group: 'Looking round', keys: 'Space + drag', does: 'Move round the picture' },
  { group: 'History', keys: 'Ctrl + Z', does: 'Undo' },
  { group: 'History', keys: 'Ctrl + Y', does: 'Redo' },
]);
