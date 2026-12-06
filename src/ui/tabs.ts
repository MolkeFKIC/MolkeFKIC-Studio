// The one tab list (4 Dec 2026). The top bar, the tab strip under it, the HELP contents, the START tiles and the
// Ctrl+PgUp / Ctrl+PgDn keys all read this file. To add a tab, add one line here (and its root div in index.html).
// Mode ids stay as they were: 'home' is still the COMPUTER tab and 'start' is the START page, so saved files and tests keep working.

export type TabId = 'caption' | 'paint' | 'dve' | 'home' | 'texture' | 'chain' | 'camcorder' | 'print' | 'audio' | 'music' | 'edit';
export type GroupId = 'graphics' | 'gameart' | 'looks' | 'sound' | 'edit';

export interface TabInfo { id: TabId; label: string; group: GroupId; hint: string }
export const GROUPS: { id: GroupId; label: string }[] = [
  { id: 'graphics', label: 'GRAPHICS' }, { id: 'gameart', label: 'GAME ART' }, { id: 'looks', label: 'LOOKS' }, { id: 'sound', label: 'SOUND' }, { id: 'edit', label: 'EDIT' },
];
export const TABS: TabInfo[] = [
  { id: 'caption', label: 'CAPTION', group: 'graphics', hint: 'The caption generator: captions, straps and title pages' },
  { id: 'paint', label: 'PAINT', group: 'graphics', hint: 'The paint system: pen, palette, cut and paste, text' },
  { id: 'dve', label: 'DVE', group: 'graphics', hint: 'DVE: period digital effects: moves, spins, page turns, cubes, wipes. Export for Unity or the EDIT tab' },
  { id: 'home', label: 'COMPUTER', group: 'gameart', hint: 'Computer: pixel art, sprites, RTS units and tile maps to the real limits of 1981-95 home computers (8-bit, 16-bit and 32-bit machines and the PC)' },
  { id: 'texture', label: 'TEXTURE', group: 'gameart', hint: 'Texture: paint texture sheets, trim sheets and atlases for your models (FBX), PBR or hand-painted, with seamless export to Unity and Blender' },
  { id: 'chain', label: 'TV CHAIN', group: 'looks', hint: 'TV Chain: run a picture through a 1985-95 camera, PAL, transmitter and TV set' },
  { id: 'camcorder', label: 'CAMCORDER', group: 'looks', hint: 'Camcorder: 1985-95 home video cameras (VHS-C, Video8, Hi8, S-VHS-C, early DV) with their date stamp and viewfinder display' },
  { id: 'print', label: 'PRINT LAB', group: 'looks', hint: 'Print Lab: 35mm prints, instant pictures, newspapers, posters, photocopies and faxes, 1985-95' },
  { id: 'audio', label: 'SOUND', group: 'sound', hint: 'Sound: edit and layer voice-overs, atmospheres, sound effects and music; try 1985-95 TV and radio sound on and off; export with or without' },
  { id: 'music', label: 'MUSIC', group: 'sound', hint: 'Music: make your own tunes with period instruments, a piano roll, a beat grid and your MIDI keyboard' },
  { id: 'edit', label: 'EDIT', group: 'edit', hint: 'Edit: cut pictures, captions and paint together, then export the whole programme through the TV Chain look' },
];
export const START_HINT = 'The START page: every tab, your recent work, tips and what\'s new';
export const tabInfo = (id: string) => TABS.find((t) => t.id === id);
export const groupOf = (id: string): GroupId | undefined => tabInfo(id)?.group;

// ---------- hidden tabs (SETTINGS > Look and layout) ----------
const HIDE_KEY = 'fkic.hiddenTabs', LAST_KEY = 'fkic.groupTabs';
const read = <T>(key: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(key) || '') as T; } catch { return fallback; } };
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* */ } };
let hidden = new Set<string>(read<string[]>(HIDE_KEY, []));
export const isHidden = (id: string) => hidden.has(id);
const shown = () => TABS.filter((t) => !hidden.has(t.id));

let current = 'caption', goTo: (mode: string) => void = () => {}, redraw = () => {};
/** Hide or show a tab. The tab you are on stays; the last visible tab cannot be hidden. */
export function setHidden(id: string, hide: boolean) {
  if (hide && (id === current || shown().length <= 1)) return;
  if (hide) hidden.add(id); else hidden.delete(id);
  write(HIDE_KEY, [...hidden]); redraw();
}
export const hiddenCount = () => hidden.size;

/** The next or previous shown tab, wrapping round (Ctrl+PgDn and Ctrl+PgUp). From START it goes to the first or last. */
export function neighbour(from: string, step: 1 | -1): string {
  const list = shown(); if (!list.length) return from;
  const i = list.findIndex((t) => t.id === from);
  if (i < 0) return (step > 0 ? list[0] : list[list.length - 1]).id;
  return list[(i + step + list.length) % list.length].id;
}

/** Build the group buttons and the tab strip. `go` is main.ts's setMode. Returns what main.ts calls after each switch. */
export function startTabBar(groupsNav: HTMLElement, strip: HTMLElement, go: (mode: string) => void) {
  goTo = go;
  const lastOf = read<Record<string, string>>(LAST_KEY, {});
  let stripGroup: GroupId | undefined = 'graphics';  // undefined on START: no strip, and its 30 px goes back to the page
  const mk = (cls: string, text: string, title: string, onclick: () => void, extra: Record<string, string> = {}) => {
    const b = document.createElement('button'); b.className = cls; b.textContent = text; b.title = title; b.addEventListener('click', onclick);
    for (const [k, v] of Object.entries(extra)) b.setAttribute(k, v);
    return b;
  };
  const groupTab = (g: GroupId) => { const l = lastOf[g]; const ok = l && !hidden.has(l) && groupOf(l) === g; return ok ? l : shown().find((t) => t.group === g)?.id; };
  function draw() {
    groupsNav.replaceChildren(mk('mode', 'START', START_HINT, () => go('start'), { 'data-mode': 'start' }),
      ...GROUPS.filter((g) => shown().some((t) => t.group === g.id)).map((g) => mk('mode grp', g.label, `${g.label}: ${shown().filter((t) => t.group === g.id).map((t) => t.label).join(', ')}`, () => { const t = groupTab(g.id); if (t) go(t); }, { 'data-group': g.id })));
    document.documentElement.classList.toggle('no-strip', !stripGroup);
    strip.replaceChildren(...shown().filter((t) => t.group === stripGroup).map((t) => mk('tab', t.label, t.hint, () => go(t.id), { 'data-mode': t.id, role: 'tab' })));
    sync(current);
  }
  function sync(mode: string) {
    current = mode;
    const g = groupOf(mode);
    if (g) { lastOf[g] = mode; write(LAST_KEY, lastOf); }
    if (g !== stripGroup) { stripGroup = g; draw(); return; }
    groupsNav.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    groupsNav.querySelectorAll<HTMLElement>('[data-group]').forEach((b) => b.classList.toggle('on', !!g && b.dataset.group === g));
    strip.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => { const on = b.dataset.mode === mode; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  }
  redraw = () => { const t = tabInfo(current); if (!t && stripGroup && !shown().some((x) => x.group === stripGroup)) stripGroup = shown()[0].group; draw(); };
  document.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || e.altKey || e.metaKey || (e.key !== 'PageUp' && e.key !== 'PageDown')) return;
    e.preventDefault(); goTo(neighbour(current, e.key === 'PageDown' ? 1 : -1));
  });
  draw();
  return { sync };
}
