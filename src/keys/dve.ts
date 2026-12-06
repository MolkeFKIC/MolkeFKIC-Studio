// DVE tab keys (src/dve/ui.ts). Change a line here when a key changes.
import { registerShortcuts } from '../help/shortcuts';

registerShortcuts('dve', [
  { group: 'Playing', keys: 'Space', does: 'Play / stop' },
  { group: 'Playing', keys: 'J / K / L', does: 'Play backwards / stop / play forwards' },
  { group: 'Playing', keys: '← / → (or , / .)', does: 'One frame back / on' },
  { group: 'Playing', keys: 'Home / End', does: 'Go to the in / out mark (or the start / end)' },
  { group: 'Marks', keys: 'I / O', does: 'Mark in / out at this frame' },
  { group: 'Marks', keys: 'X', does: 'Clear the marks' },
  { group: 'Guides', keys: 'H', does: 'Show or hide the handles' },
  { group: 'Guides', keys: 'P', does: 'Show or hide the motion path' },
  { group: 'Guides', keys: 'S', does: 'Show or hide the safe areas' },
  { group: 'History', keys: 'Ctrl + Z', does: 'Undo' },
  { group: 'History', keys: 'Ctrl + Y / Ctrl + Shift + Z', does: 'Redo' },
]);
