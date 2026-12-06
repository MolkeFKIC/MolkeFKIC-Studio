// SETTINGS: the interface's colours and text size (2 Dec 2026). Every colour of the app's frame is a CSS token on :root
// (src/style.css); this sets them from a preset or your own picks and keeps them in this computer's app storage
// (fkic.theme). The bevel shades are worked out from the face colour, so any face still looks like raised and sunken
// Windows 98 boxes. The top bar keeps MolkeFKIC's pink and green, and the machine screens are never recoloured.
import { TABS, isHidden, setHidden } from './tabs';
import { resetLayout, getLayout, setLayout } from './layout';
import { askChoice } from './dialog';
import { perfPage } from './performance';
import { logsPage } from './logpage';

export interface Theme {
  face: string; faceText: string; desk: string; titleA: string; titleB: string; titleText: string;
  field: string; fieldText: string; select: string; selectText: string; lcdBg: string; lcdText: string; accent: string; changed: string; size: number;
}
const CLASSIC: Theme = { face: '#c0c0c0', faceText: '#000000', desk: '#008080', titleA: '#000080', titleB: '#1084d0', titleText: '#ffffff',
  field: '#ffffff', fieldText: '#000000', select: '#000080', selectText: '#ffffff', lcdBg: '#1a0c06', lcdText: '#ff8a3a', accent: '#000080', changed: '#c4058b', size: 12 };
export const PRESETS: [string, Theme][] = [
  ['Windows 98', CLASSIC],
  ['MolkeFKIC', { ...CLASSIC, desk: '#3a0a2c', titleA: '#e406a2', titleB: '#ff6fcf', select: '#e406a2', accent: '#e406a2', lcdText: '#00ff11', lcdBg: '#031a06' }],
  ['Rainy Day', { ...CLASSIC, face: '#b5bcc8', desk: '#4a5a73', titleA: '#4a5a73', titleB: '#8fa0bc', select: '#4a5a73', accent: '#4a5a73' }],
  ['Marine', { ...CLASSIC, face: '#bfd3cd', desk: '#004d4d', titleA: '#006060', titleB: '#3aa0a0', select: '#006060', accent: '#006060' }],
  ['Brick', { ...CLASSIC, face: '#d2c3b0', desk: '#5c2b1f', titleA: '#802010', titleB: '#c8603c', select: '#802010', accent: '#802010' }],
  ['Late Night', { ...CLASSIC, face: '#3c3c44', faceText: '#e8e8f0', desk: '#101018', titleA: '#5500aa', titleB: '#aa00ff', field: '#1c1c22', fieldText: '#e8e8f0',
    select: '#5500aa', accent: '#aa77ff' }],
  ['High Contrast', { ...CLASSIC, face: '#000000', faceText: '#ffffff', desk: '#000000', titleA: '#800080', titleB: '#800080', field: '#000000', fieldText: '#ffffff',
    select: '#00ffff', selectText: '#000000', accent: '#ffff00', lcdText: '#ffff00', lcdBg: '#000000' }],
];
const NAMES: [keyof Theme, string, string][] = [
  ['face', 'Windows and buttons', 'The grey of every window, box and button'], ['faceText', 'Their text', ''],
  ['desk', 'Desktop', 'Behind the windows'], ['titleA', 'Title bar (left)', ''], ['titleB', 'Title bar (right)', ''], ['titleText', 'Title text', ''],
  ['field', 'Text boxes and lists', ''], ['fieldText', 'Their text', ''], ['select', 'Selected / switched on', 'Pressed keys, picked tabs, highlighted files'],
  ['selectText', 'Selected text', ''], ['accent', 'Sliders and ticks', ''], ['lcdBg', 'Status display', 'The READY line under the picture'], ['lcdText', 'Status text', ''],
  ['changed', 'Changed settings', 'A tool setting moved off its usual value (PAINT)'],
];

const STORE = 'fkic.theme';
let theme: Theme = { ...CLASSIC };
try { theme = { ...CLASSIC, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; } catch { /* */ }

const hex = (c: string) => { const n = parseInt(c.replace('#', '').padEnd(6, '0').slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a: string, b: string, t: number) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');

export function applyTheme(t: Theme = theme) {
  const r = document.documentElement.style;
  const dark = hex(t.face).reduce((s, v) => s + v, 0) / 3 < 100; // a dark face gets softer lit edges
  const set: Record<string, string> = {
    '--face': t.face, '--face-text': t.faceText, '--desk': t.desk, '--title-a': t.titleA, '--title-b': t.titleB, '--title-text': t.titleText,
    '--field': t.field, '--field-text': t.fieldText, '--select': t.select, '--select-text': t.selectText, '--accent': t.accent,
    '--lcd-bg': t.lcdBg, '--lcd-text': t.lcdText, '--changed': t.changed, '--ui-size': `${t.size}px`,
    // Windows 98 bevels from the face colour: classic grey gives exactly #fff / #dfdfdf / #808080 / #0a0a0a
    '--hi': mix(t.face, '#ffffff', dark ? 0.35 : 1), '--hi2': mix(t.face, '#ffffff', dark ? 0.18 : 0.5),
    '--lo': mix(t.face, '#000000', 1 / 3), '--dark': mix(t.face, '#000000', 0.95),
  };
  for (const [k, v] of Object.entries(set)) r.setProperty(k, v);
  window.dispatchEvent(new Event('fkic-theme')); // boxes in their own windows follow (src/ui/layout.ts)
}
const store = () => { try { localStorage.setItem(STORE, JSON.stringify(theme)); } catch { /* */ } };

// ---------- profiles (MolkeFKIC, 3 Dec 2026): your colours, text size and box layout saved under a name ----------
interface Profile { name: string; theme?: Theme; layout?: unknown; when: string }
const PSTORE = 'fkic.profiles';
let profiles: { list: Profile[]; current: string } = { list: [], current: '' };
try { profiles = { ...profiles, ...JSON.parse(localStorage.getItem(PSTORE) || '{}') }; } catch { /* */ }
const storeProfiles = () => { try { localStorage.setItem(PSTORE, JSON.stringify(profiles)); } catch { /* */ } };
/** a profile file another person (or another computer) can open */
function readProfileFile(text: string): Profile | null {
  try {
    const j = JSON.parse(text);
    if (j?.kind !== 'molkefkic-studio-profile' || typeof j.name !== 'string') return null;
    return { name: j.name, theme: j.theme ? { ...CLASSIC, ...j.theme } : undefined, layout: j.layout, when: String(j.when ?? '') };
  } catch { return null; }
}

/** The SETTINGS drop-down on the top bar. */
export function startSettings(button: HTMLElement, panel: HTMLElement) {
  applyTheme();
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = String(v);
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v as EventListener);
      else if (k in n) (n as unknown as Record<string, unknown>)[k] = v;
      else n.setAttribute(k, String(v));
    }
    n.append(...kids);
    return n;
  };
  const change = (patch: Partial<Theme>, redraw = false) => { theme = { ...theme, ...patch }; applyTheme(); store(); if (redraw) draw(); };
  let page: 'look' | 'perf' | 'logs' = 'look';
  function draw() {
    const presetKeys = PRESETS.map(([name, t]) => el('button', { class: 'key', title: `Use the ${name} colours (text size stays)`, onclick: () => change({ ...t, size: theme.size }, true) },
      el('span', { class: 'set-chip', style: `background: linear-gradient(90deg, ${t.titleA} 0 40%, ${t.face} 40% 75%, ${t.desk} 75%)` }), name));
    const colours = NAMES.map(([k, label, help]) => {
      const inp = el('input', { type: 'color', value: String(theme[k]), oninput: (e: Event) => change({ [k]: (e.target as HTMLInputElement).value } as Partial<Theme>) });
      return el('label', { class: 'set-colour', title: help || label }, inp, label);
    });
    const size = el('input', { type: 'range', min: 10, max: 16, step: 1, value: theme.size }) as HTMLInputElement;
    const box = el('input', { type: 'number', min: 10, max: 16, step: 1, value: theme.size }) as HTMLInputElement;
    const putSize = (v: number) => { v = Math.min(16, Math.max(10, Math.round(v))); size.value = box.value = String(v); change({ size: v }); };
    size.oninput = () => putSize(Number(size.value)); box.onchange = () => putSize(Number(box.value));
    const pageTabs = el('div', { class: 'set-tabs' }, ...([['look', 'Look and layout'], ['perf', 'Performance'], ['logs', 'Logs and problems']] as const).map(([k, label]) =>
      el('button', { class: 'set-tab' + (page === k ? ' on' : ''), onclick: () => { page = k; draw(); } }, label)));
    if (page === 'logs') { panel.replaceChildren(el('h2', {}, 'Settings'), pageTabs, logsPage()); return; }
    if (page === 'perf') { const top = panel.scrollTop; panel.replaceChildren(el('h2', {}, 'Settings'), pageTabs, perfPage(() => draw())); panel.scrollTop = top; return; }
    panel.replaceChildren(
      el('h2', {}, 'Settings'),
      pageTabs,
      profileBox(),
      el('fieldset', {}, el('legend', {}, 'Colour schemes'), el('div', { class: 'set-presets' }, ...presetKeys)),
      el('fieldset', {}, el('legend', {}, 'Your own colours'),
        el('p', { class: 'small' }, 'Grade the interface any way you like. The raised and sunken edges follow the window colour by themselves. The top bar keeps the MOLKEFKIC STUDIO pink and green, and the picture monitors are never changed.'),
        el('div', { class: 'set-grid' }, ...colours)),
      el('fieldset', {}, el('legend', {}, 'Text size'),
        el('label', { class: 'f slider' }, 'Text size (px)', el('span', { class: 'slider-row' },
          el('button', { class: 'nudge', title: 'Smaller', onclick: () => putSize(theme.size - 1) }, '−'), size,
          el('button', { class: 'nudge', title: 'Bigger', onclick: () => putSize(theme.size + 1) }, '+'), box))),
      el('fieldset', {}, el('legend', {}, 'Tabs on the bar'),
        el('p', { class: 'small' }, 'Untick a tab you don\'t use to take it off the bar. It stays in HELP and comes back when you tick it again. The tab you are on can\'t be hidden. Ctrl + Page Down and Ctrl + Page Up step through the tabs that show.'),
        el('div', { class: 'set-grid' }, ...TABS.map((t) => el('label', { class: 'set-colour', title: t.hint },
          el('input', { type: 'checkbox', checked: !isHidden(t.id), onchange: (e: Event) => { setHidden(t.id, !(e.target as HTMLInputElement).checked); draw(); } }), t.label)))),
      el('fieldset', {}, el('legend', {}, 'Layout'),
        el('p', { class: 'small' }, 'Drag the bar between the picture and the controls to widen or narrow them (wide controls flow into more columns). Click a box\'s title to fold it. Drag the bottom edge of a box to shorten it, or the edge after a control\'s name to widen that column. Double-click any edge to put it back.'),
        el('p', { class: 'small warn' }, 'Both resets reach every tab, not only the one you are on. Reset layout moves every box, width, fold and height back. Reset colours puts back the Windows 98 colours and 12 px text. Neither one touches a picture or a project.'),
        el('div', { class: 'keys' },
          el('button', { class: 'key red', title: 'Put every width, fold and box height in every tab back to normal. Pictures and projects are not touched, and the page does not reload.', onclick: async () => {
            if (await askChoice('Reset layout', 'Put every box, width and fold in every tab back to the default? Your pictures and projects are not touched.', [['go', 'Reset layout']]) === 'go') resetLayout();
          } }, 'Reset layout'),
          el('button', { class: 'key red', title: 'Back to the Windows 98 colours and 12 px text in every tab', onclick: async () => {
            if (await askChoice('Reset colours', 'Back to the Windows 98 colours and 12 px text in every tab? Your pictures and projects are not touched.', [['go', 'Reset colours']]) === 'go') change({ ...CLASSIC }, true);
          } }, 'Reset colours'))));
  }
  function profileBox() {
    const pick = el('select', { class: 'set-plist', size: 5, title: 'Your saved profiles' }) as HTMLSelectElement;
    for (const pr of profiles.list) {
      const parts = [pr.theme ? 'colours' : '', pr.layout ? 'layout' : ''].filter(Boolean).join(' + ');
      pick.append(el('option', { value: pr.name, selected: pr.name === profiles.current }, `${pr.name}  (${parts})`));
    }
    if (!profiles.list.length) pick.append(el('option', { disabled: true }, 'No profiles yet: save one below'));
    const chosen = () => profiles.list.find((p) => p.name === pick.value);
    const name = el('input', { type: 'text', placeholder: 'Name, e.g. Painting', value: '', maxLength: 40 }) as HTMLInputElement;
    const withCol = el('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
    const withLay = el('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
    const say = el('div', { class: 'small set-say' }, profiles.current ? `Using "${profiles.current}".` : 'Save how the app looks now, then switch between profiles in one click.');
    const snapshot = (n: string): Profile => ({ name: n, theme: withCol.checked ? { ...theme } : undefined, layout: withLay.checked ? getLayout() : undefined, when: new Date().toISOString().slice(0, 16).replace('T', ' ') });
    const put = (pr: Profile) => { const i = profiles.list.findIndex((p) => p.name === pr.name); if (i >= 0) profiles.list[i] = pr; else profiles.list.push(pr); profiles.current = pr.name; storeProfiles(); draw(); };
    const use = (pr: Profile) => {
      profiles.current = pr.name; storeProfiles();
      if (pr.theme) change({ ...pr.theme }, true);
      if (pr.layout) setLayout(pr.layout); // the boxes move to where the profile keeps them, in place
    };
    const saveNew = () => {
      const n = name.value.trim();
      if (!n) { say.textContent = 'Type a name for the profile first.'; name.focus(); return; }
      if (!withCol.checked && !withLay.checked) { say.textContent = 'Tick colours, layout or both.'; return; }
      if (profiles.list.some((p) => p.name === n) && !confirmTwice(saveBtn, 'Replace it?')) return;
      put(snapshot(n));
    };
    let armed: HTMLElement | null = null;
    /** a second click to say yes (no pop-up boxes): the button asks first */
    function confirmTwice(b: HTMLElement, ask: string) {
      if (armed === b) { armed = null; return true; }
      armed = b; const was = b.textContent; b.textContent = ask; b.classList.add('red');
      setTimeout(() => { if (armed === b) { armed = null; b.textContent = was; b.classList.remove('red'); } }, 2500);
      return false;
    }
    const saveBtn = el('button', { class: 'key', title: 'Save the colours and/or layout you have now under this name', onclick: saveNew }, 'Save as new');
    const useBtn = el('button', { class: 'key red', title: 'Switch to the chosen profile (a layout moves the boxes in place; nothing reloads and your work is kept)', onclick: () => { const pr = chosen(); if (pr) use(pr); } }, 'Use');
    const updBtn = el('button', { class: 'key', title: 'Save what you have now over the chosen profile', onclick: () => { const pr = chosen(); if (pr && confirmTwice(updBtn, 'Sure?')) put(snapshot(pr.name)); } }, 'Update');
    const delBtn = el('button', { class: 'key', title: 'Delete the chosen profile (click twice)', onclick: () => {
      const pr = chosen(); if (!pr || !confirmTwice(delBtn, 'Delete?')) return;
      profiles.list = profiles.list.filter((p) => p !== pr); if (profiles.current === pr.name) profiles.current = ''; storeProfiles(); draw();
    } }, 'Delete');
    const expBtn = el('button', { class: 'key', title: 'Save the chosen profile as a file, to keep or give to someone', onclick: () => {
      const pr = chosen(); if (!pr) return;
      const blob = new Blob([JSON.stringify({ kind: 'molkefkic-studio-profile', version: 1, ...pr }, null, 1)], { type: 'application/json' });
      const a = el('a', { href: URL.createObjectURL(blob), download: `${pr.name.replace(/[^\w -]/g, '_')}.fkicprofile.json` }); a.click();
      setTimeout(() => URL.revokeObjectURL((a as HTMLAnchorElement).href), 4000);
    } }, 'Export file…');
    const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true }) as HTMLInputElement;
    file.onchange = async () => {
      const f = file.files?.[0]; if (!f) return;
      const pr = readProfileFile(await f.text());
      if (!pr) { say.textContent = `${f.name} is not a MolkeFKIC Studio profile.`; return; }
      while (profiles.list.some((p) => p.name === pr.name)) pr.name += ' (2)';
      profiles.list.push(pr); storeProfiles(); draw();
    };
    const impBtn = el('button', { class: 'key', title: 'Open a profile file', onclick: () => file.click() }, 'Import file…');
    pick.ondblclick = () => { const pr = chosen(); if (pr) use(pr); };
    return el('fieldset', {}, el('legend', {}, 'Profiles'),
      el('div', { class: 'set-prof' }, pick, el('div', { class: 'keys two' }, useBtn, updBtn, delBtn, expBtn, impBtn, file)),
      el('div', { class: 'set-new' }, name, saveBtn),
      el('div', { class: 'set-ticks' }, el('label', {}, withCol, ' Colours and text size'), el('label', {}, withLay, ' Box layout (widths, folds, docks)')),
      say);
  }
  function show(open: boolean, which?: 'look' | 'perf' | 'logs') {
    if (which) page = which;
    if (open) draw();
    panel.hidden = !open; button.classList.toggle('on', open); button.setAttribute('aria-expanded', String(open));
  }
  button.addEventListener('click', (e) => { e.stopPropagation(); show(panel.hidden); });
  document.addEventListener('mousedown', (e) => { if (!panel.hidden && !panel.contains(e.target as Node) && e.target !== button) show(false); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { show(false); e.stopImmediatePropagation(); } }, true);
  return { show };
}
