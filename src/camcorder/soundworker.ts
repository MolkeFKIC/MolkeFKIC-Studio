// CAMCORDER tab: the camcorder's sound (sound.ts) runs here, off the main thread.
import { camcorderSound } from './sound';
import type { CamSettings } from './models';

export type ToSoundWorker = { rate: number; channels: Float64Array[] | null; cam: CamSettings; seconds: number };
export type FromSoundWorker = { ok: true; rate: number; channels: Float64Array[]; notes: string[] } | { ok: false; error: string };

self.onmessage = (e: MessageEvent<ToSoundWorker>) => {
  const m = e.data;
  try {
    const r = camcorderSound(m.channels ? { rate: m.rate, channels: m.channels } : null, m.cam, m.seconds);
    (self as unknown as Worker).postMessage({ ok: true, rate: r.clip.rate, channels: r.clip.channels, notes: r.notes } satisfies FromSoundWorker, r.clip.channels.map((c) => c.buffer as ArrayBuffer));
  } catch (err) {
    (self as unknown as Worker).postMessage({ ok: false, error: String((err as Error)?.message ?? err) } satisfies FromSoundWorker);
  }
};
