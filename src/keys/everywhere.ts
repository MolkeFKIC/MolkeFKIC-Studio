// Keys that work in every tab (src/main.ts, src/files.ts, src/ui/). Change a line here when a key changes.
import { registerShortcuts } from '../help/shortcuts';

registerShortcuts('both', [
  { group: 'Tabs', keys: 'Ctrl + Page Down / Ctrl + Page Up', does: 'Next or previous tab on the bar (tabs you have hidden are skipped)' },
  { group: 'Help', keys: 'F1', does: 'Open or close HELP, at the tab you are on' },
  { group: 'Help', keys: 'Esc', does: 'Close a drop-down (HELP, SETTINGS, FILE) or a small window' },
  { group: 'Files', keys: 'Ctrl + Shift + O', does: 'Open the FILE menu' },
  { group: 'Files', keys: 'Ctrl + Shift + B', does: 'Browse your project folder, with previews' },
  { group: 'Boxes', keys: 'Click a box title', does: 'Fold or unfold the box' },
  { group: 'Boxes', keys: 'Drag a box title', does: 'Dock it left, float it, or put it back on the right' },
  { group: 'Boxes', keys: 'Double-click an edge', does: 'Put that width or height back' },
]);
