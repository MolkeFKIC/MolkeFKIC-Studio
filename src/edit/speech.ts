// EDIT: automatic subtitles from speech (4 Dec 2026; MolkeFKIC chose Whisper on the user's own PC). The voice tracks (or, with
// none marked VO, every sound) in the range are mixed by FFmpeg and heard by whisper.cpp on this PC
// (electron/whisper.cjs: it downloads itself and the speech model the first time). Its words, each with its time,
// become subtitle lines (subs.ts fromWhisper). Nothing is sent online; the picture and the TV look are untouched.
import { bridge, type WhisperStatus } from '../desktop/bridge';
import { audible, FPS, type Project } from './project';
import { soundParts, editRange } from './render';
import { speedFilters } from './plain';
import { Sources } from './sources';
import { fromWhisper, type SubItem } from './subs';

/** The speech models on offer: id, menu name. */
export const SPEECH_MODELS: [string, string][] = [
  ['large-v3-turbo-q5_0', 'Best (large turbo, 547 MB)'],
  ['small', 'Good (small, 466 MB)'],
  ['base', 'Fast (base, 142 MB)'],
];
/** Languages Whisper knows (the common ones; auto = it works out which). It has no Irish: Irish speech comes out
 *  as English sounds. */
export const SPEECH_LANGS: [string, string][] = [
  ['auto', 'Work it out'], ['en', 'English'], ['cy', 'Welsh'], ['fr', 'French'], ['de', 'German'],
  ['es', 'Spanish'], ['it', 'Italian'], ['pt', 'Portuguese'], ['nl', 'Dutch'], ['pl', 'Polish'], ['ja', 'Japanese'],
];

/** progress: what is happening, and how far (bytes of a download, or percent while listening) */
export type SpeechTell = (stage: string, got?: number, total?: number) => void;

/** Which tracks are heard: the VO tracks if any are marked, otherwise every sound that plays. */
export function speechTracks(p: Project): { tracks: Set<string>; voiceOnly: boolean } {
  const on = audible(p);
  const vo = p.tracks.filter((t) => t.role === 'voice' && on.has(t.id)).map((t) => t.id);
  return vo.length ? { tracks: new Set(vo), voiceOnly: true } : { tracks: on, voiceOnly: false };
}

export const speechReady = (st: WhisperStatus, model: string) => st.cli && st.models.includes(model);

/** Hear the speech in the edit's range (In to Out, or all of it) and return the lines it makes. */
export async function hearSpeech(p: Project, model: string, lang: string, tell: SpeechTell): Promise<{ items: SubItem[]; from: number; to: number }> {
  const w = bridge?.whisper;
  if (!w) throw new Error('Automatic subtitles need the desktop app (MolkeFKIC Studio for Windows).');
  const { from, to } = editRange(p);
  if (to <= from) throw new Error('The edit is empty: put something on the timeline first.');
  const off = w.onProgress((q) => tell(q.stage, q.got, q.total));
  const src = new Sources('full');
  try {
    let st = await w.status();
    if (!speechReady(st, model)) { tell('Getting Whisper ready…'); st = await w.install(model); }
    const parts = soundParts(p, from, to, await speedFilters(p, src), speechTracks(p).tracks);
    if (!parts.length) throw new Error('There is no sound in that part of the edit to hear.');
    const json = await w.transcribe({ parts, seconds: (to - from) / FPS, model, lang });
    return { items: fromWhisper(json, from).filter((i) => i.start < to), from, to };
  } finally { off(); src.close(); }
}
