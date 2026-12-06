// RADIO & MUSIC: the music engine runs here, off the main thread. It keeps the session's sounds (rendered library
// songs and imported files) and each clip's processed audio between edits, and mixes the session on request: the
// clean mix (CLEAN) and the mix through the chosen period chains (THROUGH).
import { renderSong, Song } from './song';
import { mixSession, Session, Source } from './session';
import { loudness } from '../soundfx';
import { SR } from './synth';
import { resample } from '../dsp';

export type ToMusic =
  | { t: 'song'; job: number; key: string; name: string; song: Song }
  | { t: 'source'; key: string; name: string; rate: number; channels: Float64Array[] }
  | { t: 'drop'; key: string }
  | { t: 'mix'; job: number; session: Session };
export type FromMusic =
  | { t: 'song'; job: number; key: string; seconds: number; channels: Float64Array[]; ms: number }
  | { t: 'progress'; job: number; k: number }
  | { t: 'mix'; job: number; dry: Float64Array[]; after: Float64Array[] | null; ms: number; lufs: [number, number | null] }
  | { t: 'error'; job: number; error: string };

const sources = new Map<string, Source>();
const cache = new Map<string, Float64Array[]>();
const post = (m: FromMusic, tr: Transferable[] = []) => (self as unknown as Worker).postMessage(m, tr);

self.onmessage = (e: MessageEvent<ToMusic>) => {
  const m = e.data, t0 = performance.now();
  try {
    if (m.t === 'song') {
      const have = sources.get(m.key);
      if (have) { const copy = have.channels.map((c) => c.slice()); post({ t: 'song', job: m.job, key: m.key, seconds: copy[0].length / SR, channels: copy, ms: 0 }, copy.map((c) => c.buffer as ArrayBuffer)); return; }
      const r = renderSong(m.song, (k) => post({ t: 'progress', job: m.job, k }));
      sources.set(m.key, { id: m.key, name: m.name, rate: SR, channels: [r.L, r.R] });
      for (const k of [...cache.keys()]) if (k.includes(`"source":"${m.key}"`)) cache.delete(k);
      const copy = [r.L.slice(), r.R.slice()];
      post({ t: 'song', job: m.job, key: m.key, seconds: r.seconds, channels: copy, ms: performance.now() - t0 }, copy.map((c) => c.buffer as ArrayBuffer));
    } else if (m.t === 'source') {
      // imported files: brought to 48 kHz once here, so every clip operation works at one rate
      const chs = m.rate === SR ? m.channels : m.channels.map((c) => resample(c, m.rate, SR));
      sources.set(m.key, { id: m.key, name: m.name, rate: SR, channels: chs.length === 1 ? [chs[0], chs[0]] : chs.slice(0, 2) });
    } else if (m.t === 'drop') {
      sources.delete(m.key);
    } else if (m.t === 'mix') {
      const se = m.session, any = !!(se.chain || se.radio || se.tracks.some((t) => t.chain));
      const dry = mixSession(se, sources, cache, false);
      const after = any && dry[0].length ? mixSession(se, sources, cache, true) : null;
      const out = [dry[0], dry[1], ...(after ?? [])];
      if (cache.size > 300) cache.clear();
      post({ t: 'mix', job: m.job, dry: [dry[0], dry[1]], after, ms: performance.now() - t0, lufs: [loudness(dry), after ? loudness(after) : null] }, [...new Set(out.map((c) => c.buffer as ArrayBuffer))]); // a mono chain hands back one array for both sides
    }
  } catch (err) {
    post({ t: 'error', job: 'job' in m ? m.job : 0, error: String((err as Error)?.message ?? err) });
  }
};
