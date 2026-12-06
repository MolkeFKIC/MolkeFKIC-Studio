// LIBRARY: the picture library on the "Winchester disc" (about 200 pictures on the DPB 7000), browsed
// 12 at a time. Kept in this computer's app storage (IndexedDB), so it survives closing the app.
import { Store } from './store';
import type { Packed } from './layers';

export interface Entry { id?: number; title: string; date: number; thumb: string; Y: Uint8Array; Cb: Uint8Array; Cr: Uint8Array; K: Uint8Array; layers?: Packed[]; pictureAt?: number }
export const LIBRARY_SIZE = 200;   // DPB 7000 brochure: "able to store a combination of some 200 pictures"

function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('fkic-paint-library', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('pictures', { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then((d) => new Promise<T>((res, rej) => {
    const r = fn(d.transaction('pictures', mode).objectStore('pictures'));
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
}
export const list = () => tx<Entry[]>('readonly', (s) => s.getAll()).then((a) => a.sort((x, y) => y.date - x.date));
export const remove = (id: number) => tx('readwrite', (s) => s.delete(id));
/** The frame store and (since 3 Dec 2026) its layers, still separate so they stay editable. */
export function save(title: string, st: Store, thumb: string, layers: Packed[] = [], pictureAt = 0) {
  return tx('readwrite', (s) => s.add({ title, date: Date.now(), thumb, Y: st.Y.slice(), Cb: st.Cb.slice(), Cr: st.Cr.slice(), K: st.K.slice(), layers, pictureAt }));
}
export function load(e: Entry, st: Store) { st.Y.set(e.Y); st.Cb.set(e.Cb); st.Cr.set(e.Cr); st.K.set(e.K); }
