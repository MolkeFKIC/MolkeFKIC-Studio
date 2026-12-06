// TV Chain: how much of the computer the app may use (development PC: 64 GB, Ryzen 9, RTX 4070). These change only how
// fast the work goes, never what it makes: every setting here feeds the same engine the same pictures.
// Kept in the app's storage, changed under Performance on the TV CHAIN tab and in SETTINGS > Performance (both read
// and write through loadPerf / storePerf; storePerf tells every open tab with the `fkic-perf` window event).

export interface PerfSettings {
  /** engine workers for exports (each runs whole frames on one processor thread); 0 = automatic */
  threads: number;
  /** memory the TV Chain may use for exports and caches, in GB; 0 = automatic */
  ramGB: number;
  /** PAL stages (H to L) on the graphics card when there is one; off = processor only (the reference engine) */
  gpu: boolean;
  /** memory kept for the preview's stage cache, in GB; 0 = automatic (a fifth of the memory above, 0.25 to 4 GB) */
  cacheGB: number;
}

const KEY = 'fkic.chain.perf';
export const PERF_DEFAULTS: PerfSettings = { threads: 0, ramGB: 0, gpu: true, cacheGB: 0 };
/** Window events: `fkic-perf` after the settings change, `fkic-perf-clear` to empty the preview's stage cache. */
export const PERF_EVENT = 'fkic-perf', PERF_CLEAR_EVENT = 'fkic-perf-clear';

/** The machine as the app sees it (the desktop app asks the system; a browser only knows the thread count). */
export interface Machine { threads: number; totalGB: number | null; cpu: string }

export function loadPerf(): PerfSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    // the graphics card choice used to live with the TV CHAIN tab's own settings: carried over once
    let gpu = v.gpu;
    if (typeof gpu !== 'boolean') { try { gpu = JSON.parse(localStorage.getItem('fkic.chain') || '{}').gpu !== false; } catch { gpu = true; } }
    return { threads: Math.max(0, Math.floor(Number(v.threads) || 0)), ramGB: Math.max(0, Number(v.ramGB) || 0), gpu, cacheGB: Math.max(0, Number(v.cacheGB) || 0) };
  } catch { return { ...PERF_DEFAULTS }; }
}
export function storePerf(p: PerfSettings) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PERF_EVENT));
}
/** Empty the preview's kept stages (they rebuild as you work; the pictures are the same). */
export function clearPerfCaches() { if (typeof window !== 'undefined') window.dispatchEvent(new Event(PERF_CLEAR_EVENT)); }

/** About how much memory one engine worker needs while it renders a 1080-line frame pair (measured 2 Dec: about
 *  120 MB of pictures in flight plus working planes; 300 MB leaves room for the next frame waiting in its queue). */
export const WORKER_MB = 300;
/** The most workers the app will start (beyond this the threads share cores and memory traffic wins nothing). */
export const MAX_WORKERS = 32;

/** What the settings come to on this machine. */
export function resolvePerf(p: PerfSettings, m: Machine) {
  const autoRam = m.totalGB ? Math.max(2, Math.round(m.totalGB * 0.5)) : 4;   // half the memory by default
  const ramGB = p.ramGB > 0 ? (m.totalGB ? Math.min(p.ramGB, Math.max(1, m.totalGB - 2)) : p.ramGB) : autoRam;
  // automatic: every thread. The app's own thread only moves bytes now (fields are unpacked on the workers), so
  // keeping a thread back for it measured slower (2 Dec: 1.67 against 1.97 frames a second on 4 threads)
  const wantThreads = p.threads > 0 ? p.threads : m.threads;
  // a cache size set by hand takes its share (at most half) and the workers get the rest; automatic: 80 % / 20 %
  const fixedCache = p.cacheGB > 0 ? Math.round(Math.min(p.cacheGB * 1024, ramGB * 1024 * 0.5)) : 0;
  const byRam = Math.max(1, Math.floor((fixedCache ? ramGB * 1024 - fixedCache : ramGB * 1024 * 0.8) / WORKER_MB));
  const workers = Math.max(1, Math.min(MAX_WORKERS, wantThreads, byRam));
  const cacheMB = fixedCache || Math.max(256, Math.min(4096, Math.round(ramGB * 1024 * 0.2))); // the preview's stage cache
  return { workers, ramGB, cacheMB, limitedByRam: byRam < Math.min(MAX_WORKERS, wantThreads) };
}

let machine: Machine = { threads: (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2, totalGB: null, cpu: '' };
/** The desktop app tells us the machine's memory once it has asked the system. */
export function setMachine(m: Machine) { machine = m; }
export const getMachine = () => machine;
/** The settings as they come out on this machine right now (every pool of engine workers starts from this). */
export const currentPerf = () => resolvePerf(loadPerf(), machine);
