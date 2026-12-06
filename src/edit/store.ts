// EDIT mode: keeping the edit. The project and the files that live only inside the app (caption pages, paint
// pictures, photos opened in the browser) are kept in this computer's app storage (IndexedDB), so the edit is still
// there after closing the app. Videos, sound and capture folders stay where they are on disk and are used by path.
// A project can also be saved as one .fkicedit file (a .zip: project.json + those inside files) and opened again.
import { Project, readProject } from './project';
import { zip } from '../paint/zip';
import { unzip } from '../chain/extras/caption';

export interface StoredFile { name: string; data: Uint8Array }

function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('fkic-edit', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('project'); r.result.createObjectStore('files'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
function tx<T>(store: 'project' | 'files', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then((d) => new Promise<T>((res, rej) => {
    const r = fn(d.transaction(store, mode).objectStore(store));
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
}

export const putFiles = (key: string, files: StoredFile[]) => tx('files', 'readwrite', (s) => s.put(files, key));
export const getFiles = (key: string) => tx<StoredFile[] | undefined>('files', 'readonly', (s) => s.get(key));
export const deleteFiles = (key: string) => tx('files', 'readwrite', (s) => s.delete(key));
export const fileKeys = () => tx<IDBValidKey[]>('files', 'readonly', (s) => s.getAllKeys());

export const saveProject = (p: Project) => tx('project', 'readwrite', (s) => s.put(JSON.parse(JSON.stringify(p)), 'current'));
export async function loadProject(): Promise<Project | null> {
  try { const j = await tx<unknown>('project', 'readonly', (s) => s.get('current')); return j ? readProject(j) : null; } catch { return null; }
}

/** Files nobody's media uses any more (after deleting from the bin): removed from app storage. */
export async function tidyFiles(p: Project) {
  const used = new Set(p.media.map((m) => m.blob).filter(Boolean));
  for (const k of await fileKeys()) if (!used.has(String(k))) await deleteFiles(String(k));
}

/** The whole project as one .fkicedit file. */
export async function packProject(p: Project): Promise<Blob> {
  const files: StoredFile[] = [{ name: 'project.json', data: new TextEncoder().encode(JSON.stringify(p, null, 1)) }];
  for (const m of p.media) {
    if (!m.blob) continue;
    const fs = await getFiles(m.blob);
    for (const f of fs ?? []) files.push({ name: `media/${m.blob}/${f.name}`, data: f.data });
  }
  return zip(files);
}
/** Read a .fkicedit file back: the project, with its inside files put back in app storage. */
export async function unpackProject(buf: ArrayBuffer): Promise<Project> {
  const files = await unzip(buf);
  const pj = files.find((f) => f.name === 'project.json');
  if (!pj) throw new Error('That file has no project.json: it is not a MolkeFKIC edit.');
  const p = readProject(JSON.parse(new TextDecoder().decode(pj.data)));
  const byBlob = new Map<string, StoredFile[]>();
  for (const f of files) {
    const m = /^media\/([^/]+)\/(.+)$/.exec(f.name);
    if (m) { if (!byBlob.has(m[1])) byBlob.set(m[1], []); byBlob.get(m[1])!.push({ name: m[2], data: f.data }); }
  }
  for (const [k, fs] of byBlob) await putFiles(k, fs);
  return p;
}
