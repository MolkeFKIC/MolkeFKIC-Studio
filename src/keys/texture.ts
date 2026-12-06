// TEXTURE tab keys (src/texture/panels/viewport.ts for the sheet, src/texture/lightbox.ts for the model). Change a line here when a key changes.
import { registerShortcuts } from '../help/shortcuts';

registerShortcuts('texture', [
  { group: 'Tools', keys: 'B', does: 'Brush' },
  { group: 'Tools', keys: 'E', does: 'Eraser (E again goes back to your brush)' },
  { group: 'Tools', keys: 'G', does: 'Fill' },
  { group: 'Tools', keys: 'P', does: 'Pick a colour off the sheet' },
  { group: 'Tools', keys: 'I', does: 'Islands: paint only inside the UV island you click' },
  { group: 'Tools', keys: 'Alt + click', does: 'Pick a colour (Clone and Heal: set where to copy from)' },
  { group: 'Brush', keys: '[ / ]', does: 'Brush smaller / bigger' },
  { group: 'Brush', keys: 'Shift + [ / ]', does: 'Brush softer / harder' },
  { group: 'Brush', keys: 'X', does: 'Swap the two colours' },
  { group: 'Pictures', keys: 'Ctrl + V', does: 'Paste a picture to place' },
  { group: 'Pictures', keys: 'Enter / Esc', does: 'Place it / cancel' },
  { group: 'Looking round', keys: 'Wheel', does: 'Zoom the sheet (or the model)' },
  { group: 'Looking round', keys: 'Space + drag, middle button', does: 'Move round the sheet (pan the model)' },
  { group: 'Looking round', keys: 'F', does: 'Fit the sheet and frame the model' },
  { group: 'Looking round', keys: 'T', does: 'Tiled view (see the seams)' },
  { group: 'Model', keys: 'Left drag', does: 'Paint on the model (with the brush tool); turns it otherwise' },
  { group: 'Model', keys: 'Right drag', does: 'Turn the model' },
  { group: 'Model', keys: 'Shift + drag', does: 'Move the light' },
  { group: 'History', keys: 'Ctrl + Z', does: 'Undo' },
  { group: 'History', keys: 'Ctrl + Y / Ctrl + Shift + Z', does: 'Redo' },
]);
