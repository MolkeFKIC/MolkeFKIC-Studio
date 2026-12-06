// The START page (3 Dec 2026, MolkeFKIC's pick "A: Studio floor"): the landing page the app opens on. MolkeFKIC's brand on a big
// header with a studio clock, a picture tile for every tab, your recent work, a tip from Molke, what's new and the
// manuals. It only opens tabs, files and HELP: nothing here touches a picture or an export.
import { pic, molkeTip } from '../help/window';
import { TAB_NAMES, type HelpTab } from '../help/shortcuts';
import { NEWS, TIPS, TILES } from './content';

type Files = { recent(): Promise<{ name: string; path: string; kind: string; ago: string; canOpen: boolean }[]>; open(path: string, kind: never): Promise<void>; openBrowser(dir: string, mode?: 'folder' | 'recent'): void; show(open: boolean): void; hasFolders: boolean; projectFolder(): string };
type Help = { open(tab: HelpTab, chapter?: string): void; openKeys(): void };

const PREF = 'fkic.start';
const pref = { landing: true, tips: true, tip: 0 };
try { Object.assign(pref, JSON.parse(localStorage.getItem(PREF) || '{}')); } catch { /* */ }
const savePref = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch { /* */ } };
/** open the app on this page (a tick at the bottom of the page) */
export const startsOnLanding = () => pref.landing;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'class') n.className = String(v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v as EventListener);
    else if (k in n) (n as unknown as Record<string, unknown>)[k] = v;
    else n.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== false) n.append(c);
  return n;
}
const brand = (f: string) => new URL(`brand/${f}`, document.baseURI).href;
const win = (title: string, ...kids: (Node | null)[]) => el('section', { class: 'st-win' }, el('div', { class: 'st-title' }, title), ...kids);

export function startLanding(root: HTMLElement, go: (tab: string) => void, files: Files, help: Help, openSettings: () => void) {
  // ---------- the header: MolkeFKIC's brand, and a studio clock ----------
  const time = el('div', { class: 'st-time' }), date = el('small');
  const tick = () => {
    const d = new Date();
    time.textContent = d.toLocaleTimeString('en-GB', { hour12: false });
    date.textContent = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase();
  };
  tick(); setInterval(() => { if (!root.hidden) tick(); }, 1000);
  const hero = el('header', { class: 'st-hero' },
    el('div', { class: 'st-band' }),
    el('img', { class: 'st-banner', src: brand('banner.png'), alt: 'MOLKEFKIC' }),
    el('img', { class: 'st-badge', src: brand('profile.png'), alt: '' }),
    el('div', { class: 'st-studio' }, 'STUDIO'),
    el('div', { class: 'st-tag' }, 'THE 1985-95 TV, PRINT AND HOME COMPUTER STUDIO'),
    el('div', { class: 'st-clock' }, time, date));

  // ---------- a tile for every tab ----------
  const fresh = (tab: string) => NEWS.some((n) => n.tab === tab && Date.now() - Date.parse(n.date) < 2 * 86400e3);
  const grid = el('div', { class: 'st-grid' }, ...TILES.map((t) => el('div', { class: 'st-tile', role: 'button', tabIndex: 0, title: `Open ${TAB_NAMES[t.tab]}`,
    onclick: () => go(t.tab), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') go(t.tab); } },
    el('div', { class: 'st-tv' }, el('img', { src: pic(`tiles/${t.tab}.jpg`), alt: '', loading: 'lazy' })),
    el('div', { class: 'st-name' }, TAB_NAMES[t.tab]),
    el('div', { class: 'st-desc' }, t.text),
    el('button', { class: 'st-man', title: `The ${TAB_NAMES[t.tab]} manual`, onclick: (e: Event) => { e.stopPropagation(); help.open(t.tab); } }, '? Manual'),
    fresh(t.tab) ? el('b', { class: 'st-new' }, 'NEW') : null)));

  // ---------- the right-hand windows ----------
  const recentList = el('div', { class: 'st-list' });
  async function drawRecent() {
    const list = (await files.recent()).slice(0, 7);
    if (!list.length) { recentList.replaceChildren(el('div', { class: 'st-empty' }, 'Nothing opened yet. Pictures, videos and folders you open show up here.')); return; }
    recentList.replaceChildren(...list.map((r) => el('div', { class: 'st-row' + (r.canOpen ? '' : ' off'), title: r.canOpen ? `Open ${r.path}` : (files.hasFolders ? 'This file is missing, or no tab opens it' : 'In the browser, open or drop the file again (the desktop app reopens it in one click)'),
      onclick: () => { if (r.canOpen) void files.open(r.path, r.kind as never); } }, el('span', {}, r.name), el('span', { class: 'st-when' }, `${r.kind} · ${r.ago}`))));
  }
  const carry = win('Carry on where you left off', recentList, el('div', { class: 'st-keys' },
    el('button', { class: 'key', onclick: () => files.show(true), title: 'The FILE menu: recent, project folder, output folder' }, 'FILE menu…'),
    files.hasFolders ? el('button', { class: 'key', onclick: () => files.openBrowser(files.projectFolder(), files.projectFolder() ? 'folder' : 'recent'), title: 'Your project folder, full screen with previews (Ctrl + Shift + B)' }, 'Project folder') : null));

  const tipBody = el('div');
  const showTip = () => { tipBody.replaceChildren(molkeTip(TIPS[pref.tip % TIPS.length])); };
  const tipsOn = el('input', { type: 'checkbox', checked: pref.tips }) as HTMLInputElement;
  const tips = win('Did you know…?', tipBody, el('div', { class: 'st-keys' },
    el('button', { class: 'key', onclick: () => { pref.tip = (pref.tip + 1) % TIPS.length; savePref(); showTip(); } }, 'Next tip'),
    el('label', { class: 'st-tick' }, tipsOn, ' Show tips')));
  tipsOn.onchange = () => { pref.tips = tipsOn.checked; savePref(); tips.classList.toggle('st-folded', !pref.tips); };
  tips.classList.toggle('st-folded', !pref.tips);

  const fmt = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const news = win('What\'s new', el('div', { class: 'st-list st-news' }, ...NEWS.slice(0, 7).map((n) => el('div', { class: 'st-row', onclick: n.tab ? () => go(n.tab!) : null }, el('b', {}, fmt(n.date)), ` ${n.text}`))));
  const manuals = win('Manuals', el('div', { class: 'st-keys st-keys2' },
    el('button', { class: 'key', onclick: () => help.open('both') }, '📖 Open the manual'),
    el('button', { class: 'key', onclick: () => help.openKeys() }, '⌨ Every shortcut'),
    el('button', { class: 'key', onclick: () => help.open('caption', 'A name strap from start to finish') }, '🎬 Your first caption'),
    el('button', { class: 'key', onclick: () => openSettings() }, '🎨 Colours & profiles')));

  const landingOn = el('input', { type: 'checkbox', checked: pref.landing }) as HTMLInputElement;
  landingOn.onchange = () => { pref.landing = landingOn.checked; savePref(); };
  const foot = el('label', { class: 'st-foot', title: 'Untick to open the app on the tab you used last' }, landingOn, ' Open the app on this page');

  root.classList.add('st-page');
  root.replaceChildren(hero, el('div', { class: 'st-main' }, grid, el('aside', { class: 'st-side' }, carry, tips, news, manuals, foot)));
  showTip();
  return { refresh() { tick(); void drawRecent(); } };
}
