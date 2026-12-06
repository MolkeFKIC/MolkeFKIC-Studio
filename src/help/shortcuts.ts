// The shared shortcut list (3 Dec 2026). Every tab lists its keyboard keys in its own file in src/keys/ (one file per
// tab, so threads working on different tabs never clash), and the HELP window's Shortcuts page and each tab's
// "Every key" chapter are built from this list. When you add or change a key in a tab, change its line in src/keys/.
// The list only describes keys: it never changes what a key does.

import { TABS } from '../ui/tabs';

export type HelpTab = 'caption' | 'paint' | 'chain' | 'edit' | 'audio' | 'music' | 'print' | 'home' | 'camcorder' | 'dve' | 'texture' | 'both';

export interface Shortcut {
  /** the keys as you press them, joined with " + " ("Ctrl + Z"); " / " between alternatives ("← / →") */
  keys: string;
  /** what it does, in a few plain words */
  does: string;
  /** a heading to group it under on the sheet ("Typing", "Playing", ...) */
  group?: string;
  /** where it works, when that isn't the whole tab ("with the picture clicked", "in the session editor") */
  when?: string;
}

const list = new Map<HelpTab, Shortcut[]>();

/** Add a tab's keys to the shared list (called once by each file in src/keys/). */
export function registerShortcuts(tab: HelpTab, keys: Shortcut[]) {
  list.set(tab, [...(list.get(tab) ?? []), ...keys]);
}

/** The keys of one tab, in the order its file lists them. */
export function shortcutsFor(tab: HelpTab): Shortcut[] { return list.get(tab) ?? []; }

/** The order tabs appear in, on the sheet and in the help contents: the tab bar's order (src/ui/tabs.ts). */
export const TAB_ORDER: HelpTab[] = [...TABS.map((t) => t.id), 'both'];
export const TAB_NAMES = { ...Object.fromEntries(TABS.map((t) => [t.id, t.label])), both: 'Everywhere' } as Record<HelpTab, string>;
