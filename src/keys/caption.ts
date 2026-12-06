// CAPTION tab keys (the caption generator; the code is in src/caption/console.ts). Change a line here when a key changes.
import { registerShortcuts } from '../help/shortcuts';

registerShortcuts('caption', [
  { group: 'Typing', keys: 'Click the monitor', does: 'Put the cursor in that text block and row, then type' },
  { group: 'Typing', keys: 'Double-click empty picture', does: 'Start a new text block on that scan line' },
  { group: 'Typing', keys: 'Enter', does: 'Start a new row' },
  { group: 'Typing', keys: 'Backspace / Delete', does: 'Remove the character before / after the cursor (or the selection)' },
  { group: 'Typing', keys: 'Tab', does: 'Jump to the next tab position' },
  { group: 'Typing', keys: 'Alt Gr + vowel', does: 'A vowel with a fada (or press the Fada key first): á é í ó ú' },
  { group: 'Font and colour keys', keys: 'Ctrl + 1 / 2 / 3 / 4', does: 'FONT key 1 to 4 (the selection, or what you type next)' },
  { group: 'Font and colour keys', keys: 'Alt + 1 … 8', does: 'COLOR key 1 to 8 (the selection, or what you type next)' },
  { group: 'Moving and selecting', keys: '← / →', does: 'Move the cursor one character (wraps to the next row)' },
  { group: 'Moving and selecting', keys: '↑ / ↓', does: 'Move up or down a row' },
  { group: 'Moving and selecting', keys: 'Home / End', does: 'Start / end of the row' },
  { group: 'Moving and selecting', keys: 'Shift + arrows', does: 'Select letters, across rows too' },
  { group: 'Moving and selecting', keys: 'Drag across letters', does: 'Select them (Text tool)' },
  { group: 'Moving and selecting', keys: 'Double-click a word', does: 'Select the word' },
  { group: 'Moving and selecting', keys: 'Ctrl + A', does: 'Select every row of the text block' },
  { group: 'Rows', keys: 'Ctrl + ↑ / ↓', does: 'Line exchange: swap the row with the one above / below' },
  { group: 'Rows', keys: 'Ctrl + D', does: 'Copy the row underneath itself' },
  { group: 'Editing', keys: 'Ctrl + Z', does: 'Undo (the History box lists every step)' },
  { group: 'Editing', keys: 'Ctrl + Y / Ctrl + Shift + Z', does: 'Redo' },
  { group: 'Rolls and crawls', keys: 'Page Up / Page Down', does: 'Scroll through a roll or crawl while you edit it' },
  { group: 'Rolls and crawls', keys: 'Mouse wheel on the monitor', does: 'Scroll through a roll or crawl' },
  { group: 'Playing', keys: 'Ctrl + Enter', does: 'Play the caption from the start (again to stop)' },
  { group: 'Playing', keys: 'Esc', does: 'Stop playing / back to the edit view; clears the selection' },
]);
