# HELP, the shortcut list, SETTINGS profiles and the HOME page (3 Dec 2026)

MolkeFKIC (3 Dec): "we need a seriously robust help system": a help window that can go on another screen with the tab's
instructions, a folder per tab (no folders in folders), instructions grouped under headings that fold out (Expand all
to read a whole tab), small web-page style pages with pictures, "a fully fleshed instruction manual per tab". SETTINGS
stays as it is, plus profiles. And a landing page in his brand (he picked sample A, "Studio floor"). Tips are given by
Molke (the M badge in a speech bubble) instead of a lightbulb. None of this touches a picture or an export:
`npm run test:golden` stays bit-identical.

## Where each part lives

| Part | File | What to change there |
|---|---|---|
| The HELP window | `src/help/window.ts` | how the window works (folders, chapters, search, Shortcuts page, print, own window) |
| Each tab's sections | `src/help.ts` (`HELP`) | one line per control; every section is a chapter in that tab's folder |
| Overview chapters, pictures, tips | `src/help/manual.ts` (`MANUAL`) | "What this tab is for", the tour, start-to-finish walkthroughs, box notes |
| The keys | `src/keys/<tab>.ts` | **one file per tab**: add or change a key's line when a key changes |
| The shared key list | `src/help/shortcuts.ts` | the list itself (tabs fill it in through `registerShortcuts`) |
| Tour pictures | `tools/help-shots.cjs` → `public/help/tour/*.jpg`, `src/help/tour.json` | run again when a tab's boxes change |
| Other pictures | `public/help/pics/`, `public/help/tiles/`, `public/help/molke.png` | |
| SETTINGS profiles | `src/ui/theme.ts` (Profiles box), `getLayout` / `setLayout` in `src/ui/layout.ts` | |
| HOME page | `src/start/ui.ts`, words in `src/start/content.ts` (NEWS, TIPS, TILES), brand pictures in `public/brand/` | add a NEWS line when something new lands |

A tab's manual is, in order: its `MANUAL.before` chapters, its `HELP` sections, "Every key in this tab" (from
`src/keys/`), then `MANUAL.after`. The Everywhere folder is `HELP.both` plus `src/keys/everywhere.ts`.

## For anyone adding or changing a key in a tab

Change the line in that tab's `src/keys/<tab>.ts` in the same commit. A new tab adds a file there, imports it in
`src/keys/index.ts`, and adds one line to the tab list in `src/ui/tabs.ts`. `TAB_ORDER` and `TAB_NAMES` read that list.

## The HELP window

- F1 or HELP opens it on the tab you are on. Drag its title bar to move it, its corner to size it; double-click the
  title to fill the app. Esc closes it.
- **↗ Own window** moves it into a window of its own (another monitor). With "Follow the tab I'm on" ticked it shows
  each tab's manual as you switch. Close that window (or "Back in the app") to bring it home.
- Left: **Contents** (a folder per tab; a folder lists its chapters) and **Shortcuts** (every key, every tab, the tab you
  are on first, with a filter). Right: the page, chapters folding out, Expand all / Collapse all. Open chapters are
  remembered per tab (`fkic.help`).
- Search looks through every chapter and every key of every tab.
- Print opens the page with every chapter open, ready to print or save as PDF.

## SETTINGS > Profiles

A profile is a name plus the colours and text size and/or the box layout (widths, folds, heights, docks). Use switches
to it (a layout moves the boxes in place, like Reset layout; nothing reloads). Update, Delete (click twice),
Export file… (a `.fkicprofile.json` to keep or share) and Import file…. Stored in `fkic.profiles`.

## HOME

The app opens on HOME unless "Open the app on this page" is unticked (then on the tab used last). A tile per tab
(the picture, the name, a line, "? Manual", a NEW sticker for 2 days after a NEWS line names the tab), Carry on where
you left off (the FILE menu's recent list; the desktop app reopens with one click), Did you know…? (Molke's tips),
What's new and Manuals. Preferences in `fkic.start`.

## SETTINGS > Performance (3 Dec 2026)

SETTINGS has two pages: Look and layout (colours, profiles, text size, layout) and Performance
(`src/ui/performance.ts`). Performance shows this computer; the shared processing settings from `src/chain/perf.ts`
(threads, memory, preview cache, the TV CHAIN's graphics card switch; agreed with the speed work, one store
`fkic.chain.perf`, `storePerf` fires the event the TV CHAIN listens to, `clearPerfCaches` empties the preview cache);
the desktop app's start-up switch to always use the high-performance graphics card (`electron/performance.cjs`,
stored in `performance.json` in the app's settings folder, applied on Restart now); the caches (TV CHAIN preview
stages, file browser previews with a size limit, Chromium's own cache and shader cache) with size, folder and Empty;
and the work kept inside the app (IndexedDB: fkic-edit, fkic-home, fkic-paint-library), deleted only on a second click.
A window's own memory is capped at about 4 GB by Chromium's pointer compression, so there is no per-window memory
setting: the app's big jobs use memory through the export workers instead (tested 3 Dec: --max-old-space-size only
lowers the cap).
