// TV CHAIN tab keys (src/chain/ui.ts). They work once the picture has been clicked. Change a line here when a key changes.
import { registerShortcuts } from '../help/shortcuts';

const pic = 'the picture is clicked';
registerShortcuts('chain', [
  { group: 'Before and after', keys: 'B', does: 'Show the picture before the chain', when: pic },
  { group: 'Before and after', keys: 'A', does: 'Show the picture after the chain', when: pic },
  { group: 'Before and after', keys: 'W', does: 'Wipe between before and after', when: pic },
  { group: 'Before and after', keys: '← / →', does: 'Move the wipe', when: pic },
  { group: 'Before and after', keys: 'D', does: 'Wipe across or up and down', when: pic },
  { group: 'Viewing', keys: 'S', does: 'Waveform monitor and vectorscope', when: pic },
  { group: 'Viewing', keys: 'F', does: 'Full screen (Esc or F again to come back)', when: pic },
  { group: 'Moving the picture', keys: 'M', does: 'Move mode: drag to slide the picture, wheel to zoom', when: pic },
  { group: 'Moving the picture', keys: 'Arrows', does: 'Nudge the picture (Shift: a bigger step)', when: 'in Move mode' },
  { group: 'Moving the picture', keys: '+ / −', does: 'Zoom the picture', when: 'in Move mode' },
  { group: 'Moving the picture', keys: '0, or double-click', does: 'Put the picture back as it was', when: 'in Move mode' },
  { group: 'Moving the picture', keys: 'Alt + drag / Alt + wheel', does: 'Move or zoom the picture any time' },
  { group: 'Windows', keys: 'Esc', does: 'Close the bars, LUT or Measure window' },
]);
