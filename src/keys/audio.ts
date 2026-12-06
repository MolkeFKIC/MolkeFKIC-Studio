// SOUND tab keys (src/audio/sound.ts for the SESSION, src/audio/ui.ts for the TV SOUND LAB). Change a line here when a key changes.
import { registerShortcuts } from '../help/shortcuts';

registerShortcuts('audio', [
  { group: 'SESSION', keys: 'Space', does: 'Play / stop the session' },
  { group: 'SESSION', keys: 'B / A', does: 'Hear it CLEAN / THROUGH the period sound, while it plays' },
  { group: 'SESSION', keys: 'S', does: 'Split the chosen clip at the playhead', when: 'a clip is chosen' },
  { group: 'SESSION', keys: 'Ctrl+D', does: 'Duplicate the chosen clip', when: 'a clip is chosen' },
  { group: 'SESSION', keys: 'Delete', does: 'Remove the chosen clip', when: 'a clip is chosen' },
  { group: 'SESSION', keys: 'Home', does: 'Playhead back to the start' },
  { group: 'SESSION', keys: 'Ctrl+Z / Ctrl+Y', does: 'Undo / redo' },
  { group: 'SESSION', keys: 'Double-click the volume line', does: 'Add a point (double-click a point to remove it)' },
  { group: 'TV SOUND LAB', keys: 'Space', does: 'Play / stop' },
  { group: 'TV SOUND LAB', keys: 'B / A', does: 'Hear the sound before / after the chain' },
]);
