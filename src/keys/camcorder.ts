// CAMCORDER tab keys (src/camcorder/ui.ts). They work once the picture has been clicked. Change a line here when a key changes.
import { registerShortcuts } from '../help/shortcuts';

const pic = 'the picture is clicked';
registerShortcuts('camcorder', [
  { group: 'Viewing', keys: 'B', does: 'Show the picture before the camcorder', when: pic },
  { group: 'Viewing', keys: 'H', does: 'Show or hide the indicator outlines', when: pic },
  { group: 'On-screen display', keys: 'Arrows', does: 'Nudge the chosen indicator (Shift: a bigger step)', when: pic },
  { group: 'On-screen display', keys: 'Mouse wheel', does: 'Scale the indicator under the pointer', when: pic },
  { group: 'On-screen display', keys: 'Drag / drag a corner', does: 'Move the indicator, or size it from a yellow corner (Shift: straight moves)', when: pic },
  { group: 'Viewing', keys: 'Space', does: 'Play the shot (renders once, then loops)', when: pic },
  { group: 'Editing', keys: 'Ctrl+Z / Ctrl+Y', does: 'Undo and redo (the History box lists every step)', when: 'anywhere in the tab, except while typing' },
]);
