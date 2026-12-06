// Where exports go: the one save rule every tab uses (4 Dec 2026, MolkeFKIC's answers in the architecture thread).
//  - Desktop app with "save straight to output folder" switched on (FILE menu > Output): every export goes into the
//    output folder with no dialog. A file never overwrites one already there: the new one gets _2, _3 ... instead.
//    A frame sequence gets its own new folder there, named after the export.
//  - Otherwise: a Save (or folder) dialog that starts in the output folder.
//  - Plain browser: saveOut downloads; exportPath / exportFolder return '' (they need the desktop app).
// Project files the user keeps working on (an EDIT .fkicedit) are not exports: they always ask, so they don't use this.
// Tests: tools/desktop-test.ts drives this module against an in-memory desktop (tools/desktop-fake.ts).
import { bridge } from './bridge';

export interface Filter { name: string; extensions: string[] }
type Filters = Filter | Filter[] | undefined;
const list = (f: Filters) => (f ? (Array.isArray(f) ? f : [f]) : undefined);

/** the output folder when saves go straight there, else '' (asks the desktop each time, so FILE menu changes count at once) */
async function straightFolder(): Promise<string> {
  if (!bridge?.files) return '';
  const s = await bridge.files.state();
  return s.outputFolder && s.straightToOutput ? s.outputFolder : '';
}
export const join = (dir: string, name: string) => `${dir.replace(/[\\/]+$/, '')}${dir.includes('\\') ? '\\' : '/'}${name}`;

/** `name`, or name_2, name_3 ... (before the extension) so it matches nothing already in `taken` (Windows ignores case) */
export function freeName(name: string, taken: Iterable<string>): string {
  const have = new Set([...taken].map((t) => t.toLowerCase()));
  if (!have.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 2; ; n++) { const c = `${stem}_${n}${ext}`; if (!have.has(c.toLowerCase())) return c; }
}
async function freeIn(dir: string, name: string): Promise<string> {
  let taken: string[] = [];
  try { taken = await bridge!.listFolder(dir); } catch { /* a new or unreadable folder: nothing to avoid */ }
  return join(dir, freeName(name, taken));
}

/** Where to save one export file that the app or FFmpeg writes. '' = cancelled (or no desktop app). */
export async function exportPath(name: string, filters?: Filters, title = 'Save'): Promise<string> {
  if (!bridge) return '';
  const out = await straightFolder();
  if (out) return freeIn(out, name);
  return (await bridge.pickSave({ title, name, filters: list(filters) })) ?? '';
}

/** A folder for a frame sequence (or a batch of files). Straight saves: a new folder `name` (or name_2 ...) inside the
 *  output folder, made now. Otherwise a folder dialog. '' = cancelled (or no desktop app). */
export async function exportFolder(name: string): Promise<string> {
  if (!bridge) return '';
  const out = await straightFolder();
  if (!out) return (await bridge.pickFolder()) ?? '';
  const dir = await freeIn(out, name);
  await bridge.makeFolder(dir);
  return dir;
}

/** Save bytes the app made (a still, a WAV, a zip, a look...). Returns where it went ('' if cancelled). */
export async function saveOut(data: Blob, name: string, filters?: Filters, title = 'Save'): Promise<string> {
  if (bridge) {
    const file = await exportPath(name, filters, title);
    if (!file) return '';
    await bridge.writeFile(file, new Uint8Array(await data.arrayBuffer()));
    return file;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'your Downloads folder';
}
