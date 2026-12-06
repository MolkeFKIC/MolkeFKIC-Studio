// How the SOUND and MUSIC tabs hand things to each other (MolkeFKIC, 4 Dec 2026): MUSIC sends a finished tune to SOUND as
// a clip, SOUND opens a library jingle in MUSIC to change it. Kept tiny so neither tab depends on the other.
import type { Song } from './music/song';

export interface SoundIncoming { name: string; rate: number; channels: Float64Array[]; note?: string }
type H<T> = ((m: T) => Promise<string>) | null;
let soundH: H<SoundIncoming> = null, musicH: H<{ name: string; song: Song }> = null;
let go: ((mode: string) => void) | null = null;

/** Put a sound on the SOUND tab's session at the playhead, and show the SOUND tab. */
export async function sendToSound(m: SoundIncoming): Promise<string> {
  if (!soundH) go?.('audio'); // tabs start when first opened (main.ts): opening it registers the handler
  if (!soundH) return 'Open the SOUND tab once, then try again.';
  const s = await soundH(m); go?.('audio'); return s;
}
export const onSound = (h: H<SoundIncoming>) => { soundH = h; };
/** Open a song (a library jingle) in the MUSIC tab as blocks you can change, and show the MUSIC tab. */
export async function openInMusic(name: string, song: Song): Promise<string> {
  if (!musicH) go?.('music');
  if (!musicH) return 'Open the MUSIC tab once, then try again.';
  const s = await musicH({ name, song }); go?.('music'); return s;
}
export const onMusic = (h: H<{ name: string; song: Song }>) => { musicH = h; };
/** main.ts tells us how to switch tabs. */
export const setTabSwitcher = (f: (mode: string) => void) => { go = f; };
