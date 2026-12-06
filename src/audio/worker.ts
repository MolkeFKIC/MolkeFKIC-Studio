// AUDIO tab: the sound engine runs here, off the main thread, so the tab stays smooth while a long file processes.
import { processAudio, StageNote } from './engine';
import type { AudioLook } from './look';

export type ToAudioWorker = { job: number; rate: number; channels: Float64Array[]; look: AudioLook };
export type FromAudioWorker =
  | { job: number; ok: true; rate: number; channels: Float64Array[]; notes: StageNote[]; mono: boolean; limiterMaxDb: number; ms: number }
  | { job: number; ok: false; error: string };

self.onmessage = (e: MessageEvent<ToAudioWorker>) => {
  const m = e.data, t0 = performance.now();
  try {
    const r = processAudio({ rate: m.rate, channels: m.channels }, m.look);
    const msg: FromAudioWorker = { job: m.job, ok: true, rate: r.clip.rate, channels: r.clip.channels, notes: r.notes, mono: r.mono, limiterMaxDb: r.limiterMaxDb, ms: performance.now() - t0 };
    (self as unknown as Worker).postMessage(msg, r.clip.channels.map((c) => c.buffer as ArrayBuffer));
  } catch (err) {
    (self as unknown as Worker).postMessage({ job: m.job, ok: false, error: String((err as Error)?.message ?? err) } satisfies FromAudioWorker);
  }
};
