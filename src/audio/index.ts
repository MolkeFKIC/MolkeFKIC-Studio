// AUDIO tab: what other tabs use (the Editor's export applies the AUDIO tab's chosen look to its sound track).
//
//   const look = currentAudioLook();               // null = Off (sound passes untouched)
//   if (look) wav = writeWav(processAudio(readWav(wav), look).clip, 16);
//
// processAudio is pure and deterministic: the same sound and look always give the same samples.
export { readWav, writeWav } from './wav';
export { PRESETS, cleanLook } from './look';
export type { AudioLook } from './look';
import { AudioLook, cleanLook, PRESETS } from './look';

export const LOOK_STORE = 'fkic.audio.look';      // the look chosen in the AUDIO tab
const USE_STORE = 'fkic.audio.useInExport';         // 'on' (default) or 'off'

/** The look set in the AUDIO tab, or null when the tab's "Use in video exports" is off. */
export function currentAudioLook(): AudioLook | null {
  try {
    if (localStorage.getItem(USE_STORE) === 'off') return null;
    const s = localStorage.getItem(LOOK_STORE);
    return s ? cleanLook(JSON.parse(s)) : null;
  } catch { return null; }
}
export function storeAudioLook(look: AudioLook) { try { localStorage.setItem(LOOK_STORE, JSON.stringify(look)); } catch { /* */ } }
export function useInExport(): boolean { try { return localStorage.getItem(USE_STORE) !== 'off'; } catch { return true; } }
export function setUseInExport(on: boolean) { try { localStorage.setItem(USE_STORE, on ? 'on' : 'off'); } catch { /* */ } }

/** A small control for another tab's export panel: Off, the AUDIO tab's look, or one of the presets. */
export function audioLookPicker(onChange?: (look: AudioLook | null) => void): { element: HTMLElement; get: () => AudioLook | null } {
  const sel = document.createElement('select');
  const add = (v: string, t: string) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o); };
  add('off', 'Off (sound untouched)'); add('tab', 'Same as the AUDIO tab'); PRESETS.forEach((p, i) => add('p' + i, p.name));
  sel.value = currentAudioLook() ? 'tab' : 'off';
  const get = (): AudioLook | null => {
    if (sel.value === 'off') return null;
    if (sel.value === 'tab') { try { const s = localStorage.getItem(LOOK_STORE); return s ? cleanLook(JSON.parse(s)) : cleanLook(PRESETS[1]); } catch { return cleanLook(PRESETS[1]); } }
    return cleanLook(PRESETS[Number(sel.value.slice(1))]);
  };
  sel.onchange = () => onChange?.(get());
  const label = document.createElement('label'); label.className = 'f';
  label.title = 'The 1985-95 TV sound chain from the AUDIO tab, applied to this export\'s sound track.';
  label.append('Period sound', sel);
  return { element: label, get };
}
