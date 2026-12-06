// TEXTURE autosave: keeps the set you are painting in app storage, without writing an export.
// The set is saved a short while after each change, and at once when the page hides or unloads (a closing window fires both).
// `createAutosave` has no browser calls, so tools/texture-autosave-test.ts runs it with fake timers and storage.
import { storeWork, loadWork } from './project';
import { Ctx } from './panels/context';

export interface AutosaveIO {
  /** The set as text, or null when there is nothing to keep. */
  snapshot: () => string | null;
  write: (text: string) => Promise<void>;
  /** True while a stroke is still being drawn: the save waits for the pen to lift. */
  busy: () => boolean;
  say: (message: string, warn?: boolean) => void;
}

export function createAutosave(io: AutosaveIO, delayMs = 2500, retryMs = 400) {
  let armed = false, dirty = false, timer: ReturnType<typeof setTimeout> | undefined, writing: Promise<void> = Promise.resolve();

  const save = (): Promise<void> => {
    clearTimeout(timer);
    if (!armed || !dirty) return writing;
    dirty = false;
    const text = io.snapshot();
    if (text === null) return writing;
    writing = writing.then(() => io.write(text)).catch(() => { dirty = true; io.say('Could not keep the work in app storage: use Save set.', true); });
    return writing;
  };
  const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => { if (io.busy()) later(retryMs); else void save(); }, ms); };

  return {
    /** Start saving. Until then touch and flush do nothing, so the blank set made at start-up cannot cover the saved work. */
    arm() { armed = true; },
    /** Something changed: save soon. */
    touch() { if (!armed) return; dirty = true; later(delayMs); },
    /** Save now if anything changed (window closing). Resolves when the write has finished. */
    flush: save,
    get dirty() { return dirty; },
  };
}

/** Start autosave for the TEXTURE tab. Replaces `tex.persist`, which the other panels call after a change. */
export function autosavePanel(tex: Ctx) {
  const a = createAutosave({ snapshot: () => tex.groupText(), write: (t) => storeWork('current', t), busy: () => tex.painting, say: (m, w) => tex.status(m, w) });
  tex.persist = () => a.touch();
  // ui.ts brings the saved set back as soon as the storage read ends. Start saving only after that has had time to land.
  void loadWork('current').catch(() => null).then(() => setTimeout(() => a.arm(), 500));
  const leave = () => { void a.flush(); };
  addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave(); });
}
