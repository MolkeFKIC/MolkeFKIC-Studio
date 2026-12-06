// MUSIC tab keys (src/music/ui.ts). Change a line here when a key changes.
import { registerShortcuts } from '../help/shortcuts';

registerShortcuts('music', [
  { group: 'Playing', keys: 'Space', does: 'Play / stop (loops the picked block)' },
  { group: 'Playing', keys: 'A W S E D F T G Y H U J K O L P ;', does: 'Play notes from the computer keyboard (A is C)' },
  { group: 'Playing', keys: 'Z / X', does: 'Keyboard one octave down / up' },
  { group: 'Playing', keys: 'R', does: 'Record what you play into the picked block' },
  { group: 'Blocks', keys: 'Ctrl+C / Ctrl+V', does: 'Copy the picked block / paste a linked copy after it' },
  { group: 'Blocks', keys: 'Delete', does: 'Remove the picked block' },
  { group: 'Blocks', keys: 'Double-click the song lane', does: 'A new block' },
  { group: 'Notes', keys: 'Click', does: 'Add a note or a beat (click a beat again to remove it)' },
  { group: 'Notes', keys: 'Right-click', does: 'Remove a note / add a soft beat' },
  { group: 'Edit', keys: 'Ctrl+Z / Ctrl+Y', does: 'Undo / redo' },
]);
