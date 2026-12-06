// src/chain/unitymodel.ts is a hand port of the game's Broadcast look. This check fails when any of the three game files it
// copies has changed since the port, so the port is updated in the same job. Needs a game project checkout: $GAME_PROJECT, or
// ../game-project next to this repo; with none it prints "skipped" and passes.
// After porting a change: put the new fingerprints below (the check prints them) and the game project commit in unitymodel.ts.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

const PORTED = { // the game project ab4cd7d (1 Dec 2026); sha256 of the file with CRLF made LF, first 16 hex digits
  'Assets/_Game/Art/Shaders/Broadcast.shader': '296b81f0c86bad77',
  'Assets/_Game/Scripts/Look/Broadcast/BroadcastFeature.cs': 'ed0686d538597da0',
  'Assets/_Game/Scripts/Look/Broadcast/BroadcastFilters.cs': 'fb27e722cf12a98a',
};

const root = [process.env.GAME_PROJECT, '../game-project'].filter(Boolean).map((p) => resolve(p))
  .find((p) => existsSync(join(p, 'Assets')));
if (!root) { console.log('unity-model: skipped (no game project checkout found)'); process.exit(0); }

let changed = 0;
for (const [file, want] of Object.entries(PORTED)) {
  const path = join(root, file);
  if (!existsSync(path)) { console.log(`missing in the game project: ${file}`); changed++; continue; }
  const got = createHash('sha256').update(readFileSync(path, 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 16);
  if (got !== want) { console.log(`changed since the port: ${file} (now ${got})`); changed++; }
}
if (changed) { console.log('Port the change into src/chain/unitymodel.ts, then update PORTED in this file.'); process.exit(1); }
console.log('unity-model: port matches the game project');
