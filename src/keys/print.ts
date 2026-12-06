// PRINT LAB tab keys (src/print/ui.ts). They work once the picture has been clicked. Change a line here when a key changes.
import { registerShortcuts } from '../help/shortcuts';

const pic = 'the picture is clicked';
registerShortcuts('print', [
  { group: 'Before and after', keys: 'B', does: 'Show the picture before the print', when: pic },
  { group: 'Before and after', keys: 'A', does: 'Show the print', when: pic },
  { group: 'Before and after', keys: 'W', does: 'Wipe between them (drag on the picture to move it)', when: pic },
  { group: 'Recipes', keys: '[  ]', does: 'Previous / next recipe (step through all of them)', when: pic },
]);
