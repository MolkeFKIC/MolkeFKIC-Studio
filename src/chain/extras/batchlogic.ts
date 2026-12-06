// TV Chain extra: batch and watch folder, the parts with no desktop calls (so the node tests can check them).
export interface Entry { name: string; path: string; dir: boolean; size: number; mtime: number; frames?: number }
export type ItemKind = 'picture' | 'exr' | 'video' | 'capture';
export function kindOf(e: Entry): ItemKind | null {
  if (e.dir) return e.frames ? 'capture' : null;
  const n = e.name.toLowerCase();
  if (n.endsWith('.exr')) return 'exr';
  if (/\.(png|jpe?g|webp|bmp)$/.test(n)) return 'picture';
  if (/\.(mp4|mov|m4v|mkv|avi|mts|m2ts|mxf|webm|mpg|mpeg|dv|wmv|tiff?)$/.test(n)) return 'video';
  return null;
}
/** Watch: which entries are new and have stopped growing since the last look. */
export class Watcher {
  private last = new Map<string, string>();
  private seen = new Set<string>();
  constructor(already: string[]) { for (const p of already) this.seen.add(p); }
  ready(entries: Entry[]): Entry[] {
    const out: Entry[] = [];
    for (const e of entries) {
      if (this.seen.has(e.path)) continue;
      const sig = `${e.size}:${e.mtime}:${e.frames ?? 0}`;
      if (this.last.get(e.path) === sig) { this.seen.add(e.path); out.push(e); }
      this.last.set(e.path, sig);
    }
    return out;
  }
}
