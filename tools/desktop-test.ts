// DESKTOP checks: the save rule every export follows (src/desktop/save.ts), run against an in-memory desktop instead
// of Windows. With "save straight to output folder" on, exports land in the output folder with no dialog and never
// overwrite (name_2, name_3 ...), and a frame sequence gets its own new folder. With it off, the dialog decides.
//
// Run: npm run test:desktop
let fails = 0, passes = 0;
const ok = (cond: boolean, what: string, detail = '') => { if (cond) passes++; else { fails++; console.log(`FAIL  ${what}${detail ? ' · ' + detail : ''}`); } };

// ---------- the fake desktop (stands in for electron/preload.cjs on window.fkic) ----------
const disk = new Map<string, Uint8Array | 'dir'>();          // path -> bytes, or a folder
const state = { recent: [], projectFolder: '', outputFolder: 'C:\\Out', straightToOutput: true };
const dialogs: string[] = [];                                  // every dialog the app opened
let dialogAnswer: string | null = 'C:\\Picked\\chosen.mp4';
const parent = (p: string) => p.replace(/[\\/][^\\/]*$/, '');
const fake = {
  isApp: true,
  files: { state: async () => ({ ...state }) },
  pickSave: async (o: { name?: string }) => { dialogs.push(`save:${o.name}`); return dialogAnswer; },
  pickFolder: async () => { dialogs.push('folder'); return dialogAnswer; },
  listFolder: async (dir: string) => [...disk.keys()].filter((p) => parent(p) === dir).map((p) => p.slice(dir.length + 1)),
  makeFolder: async (dir: string) => { disk.set(dir, 'dir'); return true; },
  writeFile: async (file: string, data: Uint8Array) => { disk.set(file, data); return true; },
};
(globalThis as unknown as { fkic: unknown }).fkic = fake;
const { exportPath, exportFolder, saveOut, freeName } = await import('../src/desktop/save');

// ---------- free names ----------
ok(freeName('clip.mp4', []) === 'clip.mp4', 'a free name is kept');
ok(freeName('clip.mp4', ['clip.mp4']) === 'clip_2.mp4', 'a taken name gets _2');
ok(freeName('clip.mp4', ['CLIP.MP4', 'clip_2.mp4']) === 'clip_3.mp4', 'case is ignored, like Windows');
ok(freeName('look.tvlook.json', ['look.tvlook.json']) === 'look.tvlook_2.json', 'the number goes before the last extension');
ok(freeName('frames', ['frames']) === 'frames_2', 'a folder name gets _2');

// ---------- straight to the output folder ----------
disk.clear(); dialogs.length = 0;
let p = await exportPath('edit.mp4', { name: 'MP4', extensions: ['mp4'] });
ok(p === 'C:\\Out\\edit.mp4', 'straight: an export goes into the output folder', p);
ok(dialogs.length === 0, 'straight: no dialog');
disk.set('C:\\Out\\edit.mp4', new Uint8Array(1));
p = await exportPath('edit.mp4');
ok(p === 'C:\\Out\\edit_2.mp4', 'straight: never over an existing file', p);
const where = await saveOut(new Blob([new Uint8Array([7, 8, 9])]), 'edit.mp4');
ok(where === 'C:\\Out\\edit_2.mp4', 'straight: saveOut writes to the free name', where);
ok((disk.get('C:\\Out\\edit.mp4') as Uint8Array).length === 1, 'straight: the old file is untouched');
ok(String(disk.get('C:\\Out\\edit_2.mp4')) === '7,8,9', 'straight: the new bytes are written');
let d = await exportFolder('frames');
ok(d === 'C:\\Out\\frames' && disk.get(d) === 'dir', 'straight: a sequence gets a new folder, made now', d);
d = await exportFolder('frames');
ok(d === 'C:\\Out\\frames_2' && disk.get(d) === 'dir', 'straight: a second sequence gets frames_2', d);
ok(dialogs.length === 0, 'straight: still no dialog');

// ---------- straight saves switched off ----------
state.straightToOutput = false; dialogs.length = 0;
p = await exportPath('edit.mp4', [{ name: 'MOV', extensions: ['mov'] }]);
ok(p === 'C:\\Picked\\chosen.mp4' && dialogs[0] === 'save:edit.mp4', 'off: the Save dialog decides', p);
dialogAnswer = 'C:\\Picked';
d = await exportFolder('frames');
ok(d === 'C:\\Picked' && dialogs[1] === 'folder', 'off: the folder dialog decides', d);
dialogAnswer = null;
ok(await exportPath('x.mp4') === '' && await exportFolder('x') === '', 'off: cancelling gives an empty path');
ok(await saveOut(new Blob([]), 'x.wav') === '', 'off: cancelling saveOut writes nothing');

// ---------- no output folder picked ----------
state.straightToOutput = true; state.outputFolder = ''; dialogs.length = 0; dialogAnswer = 'C:\\Picked\\a.wav';
p = await exportPath('a.wav');
ok(p === 'C:\\Picked\\a.wav' && dialogs.length === 1, 'no output folder: falls back to the dialog', p);

console.log(`${fails ? 'FAILED' : 'OK'}: ${passes} passed, ${fails} failed.`);
process.exit(fails ? 1 : 0);
