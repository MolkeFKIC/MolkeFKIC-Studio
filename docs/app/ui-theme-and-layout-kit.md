# The interface system: Windows 98 theme and layout kit (2 Dec 2026)

MolkeFKIC (2 Dec): a boxy Windows 98 style that can be gridded out, MOLKEFKIC STUDIO kept pink and green on the top bar,
a Settings tab to change the interface colours, and columns and boxes that stretch like Excel columns and rows,
keeping every slider's − / + buttons. Styling and layout only: the TV Chain golden outputs (`npm run test:golden`)
are untouched, and the machine screens (the monitors) are never restyled. (MolkeFKIC, 3 Dec 2026: the PAINT tab's menu strip
moved off the picture into Windows 98 boxes, menu on the left and palette on the right; the machine's limits, colours and
output are unchanged.)

## For anyone adding a tab or panel (EDIT, AUDIO, extras, ...)

Use the shared class names and you get the look, the colour settings and the layout tools for free:

| Use | Markup |
|---|---|
| A screen | a parent with an **id** (it names the screen's saved layout), holding `<main class="monitor-side">` then `<aside class="console">`. Add a `data-title` on either to name its title bar. |
| A group box | `<fieldset><legend>Name</legend>...</fieldset>` directly inside `.console` (foldable, height-draggable; keep legends unique within a screen) |
| A button | `button.key` (`.on` = switched on / pressed, `.red` = bold main action, `.dark` = plain); top-bar menus `button.mode.small` |
| A row of buttons | `div.keys` (auto columns), `div.keys.col3`, `div.keys.two` |
| A named control | `label.f` = name + control in two columns (the names column is draggable) |
| A slider | `label.f.slider` > `span.slider-row` > `button.nudge` − , `input[type=range]`, `button.nudge` +, `input[type=number]` (always keep − / +) |
| Status line | `div.panel-display` (`.warn`), help text `div.hint`, small print `.small` |
| A drop-down window on the top bar | a button in `.monitor-keys` / `.menu-keys` + `div.help-panel` (first `h2` becomes its title bar) |
| A floating window | `div.help-panel.bars-panel` |
| A question for the user | `askText` or `askChoice` from `src/ui/dialog.ts` (a Windows 98 box; Esc cancels and the answer is `null`). Never `prompt()`: Electron has none. `confirm()` still works. |
| A box that starts in the left dock | `<fieldset data-dock="left">` (it stays there, or wherever the user moves it) |

### Shared Layers box, History and transform handles (3 Dec 2026)

PAINT, EDIT, CAPTION (and any tab with movable pictures) use the same three parts in `src/ui/`, so they look and behave the same:

| Part | File | What the tab gives it |
|---|---|---|
| Transform handles and their maths (move / size, rotate, skew, perspective, 16-point warp, crop; 🔒 keep shape, Shift for straight moves and 15° turns) | `src/ui/transform.ts` | a shape `{ pts (16, row by row), warped, crop }` in its own pixel units, and the pixel shape (`aspect`, 768/720 in PAINT). `handles`, `startDrag`, `dragTo`, `dragChanged`, `inside`, `mapper`, `unmap`. Drawing the handles stays in the tab. |
| Layers list (eye, 🔒, thumbnail, name with Ctrl / Shift pick, ▲ ▼) | `src/ui/layerlist.ts` | the rows top first (`LayerRow`) and what a pick does. Classes `.ui-layers`, `.ui-layer`, `.ui-thumb`, `.ui-lock`. |
| Undo / redo with a History list in plain words | `src/ui/history.ts` | how to take and put back a snapshot. `push`, `once` (one step for a slider drag), `drop`, `back`, `forward`, `stash` / `unstash` (per frame or clip). Classes `.ui-history`, `.ui-hist`. |

They never touch what a tab exports.

Colours: only ever use the tokens on `:root` in `src/style.css` (`--face`, `--face-text`, `--field`, `--field-text`,
`--select`, `--select-text`, `--title-a/b`, `--title-text`, `--desk`, `--lcd-bg/--lcd-text`, `--accent`, `--changed` (a setting moved off its usual value), and the
bevels `--raised` / `--sunken` as box-shadows). Never hard-code a grey or white: Settings regrades them all.
Text size is `--ui-size`. Don't add `text-transform` or the Brand font outside the top bar's logo.

## The top bar and tab strip (4 Dec 2026, MolkeFKIC's option B)

- The pink bar holds the logo, FILE, START, five task groups (GRAPHICS, GAME ART, LOOKS, SOUND, EDIT) and the right-hand
  keys. A Windows 98 tab strip under it shows the open group's tabs. A group button opens that group's last tab.
- **One tab list**: `src/ui/tabs.ts` (id, label, group, hint). The bar, the strip, `TAB_ORDER`, the START tiles and
  Ctrl+PgUp / Ctrl+PgDn all read it. Mode ids did not change: `home` is the COMPUTER tab, `start` is the START page.
- **Hidden tabs**: SETTINGS > Look and layout > Tabs on the bar. Stored in `localStorage` (`fkic.hiddenTabs`).
- **`--bar-h`** (`src/style.css`, top of `:root`) is the height of bar plus strip. Every `calc(100vh - ...)` reads it,
  so changing the bar means changing that one number (and `--strip-h`).
- Test robots switch tabs with `window.fkicGo(mode)`, because the strip shows only one group at a time.

## Docking (MolkeFKIC, 2 Dec: "like Unity's interface ... placed on other screens")

Every group box directly inside a `.console` can live in one of four places, remembered per screen and per box title
in `fkic.layout` (`dock`): **right** (the controls, normal), **left** (a dock opened on the left of the picture),
**float** (a window over the screen, moved by its title bar, sized from its corner) and **window** (its own OS window,
which can go on another monitor; closing it brings the box back). Drag a box by its legend, or use the legend buttons
« » □ ↗. Settings > Reset layout puts every box back in every tab, in place (it asks first and never touches a picture).

Rules of the kit (v0.5.0, `src/ui/layout.ts`):

- **A dock keeps every box.** Docking adds a box and never removes another. A drop lands above or below the box under
  the pointer (a blue line shows where). The order is saved per dock in `fkic.layout` (`order`, optional, so older
  saves and Profiles load unchanged); boxes with no saved order keep the order the tab built them in.
- **Boxes never overlap in a dock.** A bottom-edge drag changes only that box (60 px minimum). Floating windows may
  cover things by design.
- **Every drag ends cleanly.** All drags use `trackDrag`, which ends on pointerup, pointercancel, a lost pointer or a
  window blur and always clears the `resizing`, `resizing-row` and `dragging-box` body classes. A pen on Windows can
  cancel a drag instead of releasing it.
- **`resetDocks(key)`** puts one screen's boxes back (places, order, widths, box heights) with no reload and no change
  to any picture. PAINT's View box has a "reset docks" key for it. Folds and the names column stay as they are.
- **Test:** `npm run test:dock` (`tools/dock-test.cjs`, needs `dist/`) drags with real pointer events in PAINT and
  CAPTION, checks order, overlaps, resizing, cancelled drags and Reset docks. It is part of `npm run verify`.

What a tab must do for this to work: nothing new, but

- **Keep legends unique** within a screen (the legend text is the box's key).
- **Always build every box into the `.console`.** When a tab rebuilds its controls, the kit moves each fresh box to
  its place and replaces the older copy there. Don't hold on to boxes you built earlier.
- **Find your controls through the variables you built them with**, not `console.querySelector(...)`: a docked box is
  no longer inside the console. In an own window, `document` is the main window's; keyboard shortcuts on `window`
  only fire when the main window has focus.
- Event listeners move with the box, so sliders, − / + and keys keep working wherever it is.

## Files

- `src/style.css`: the tokens and every component style.
- `src/ui/theme.ts`: SETTINGS drop-down: 7 colour schemes, a picker per token, text size (slider with − / +),
  Reset colours / Reset layout. Stored in `fkic.theme`. Bevel shades are worked out from the face colour.
- `src/ui/layout.ts`: finds every `.monitor-side` + `.console` pair (also ones added later) and adds the splitter
  (drag, double-click resets; a wide console flows boxes into columns, `--box-w`), the title bars, folding boxes
  (click the legend), the box bottom-edge drag (max height, scrolls inside), the label-column drag and docking (left
  dock, floating windows, own windows). Stored per screen in `fkic.layout`.

## HELP, shortcuts, profiles and HOME (3 Dec 2026)

See `docs/app/help-window-shortcuts-home-page.md`. In short: when a tab gains or changes a key, change its line in `src/keys/<tab>.ts`; a
control's help line lives in `src/help.ts`; overview pages and pictures in `src/help/manual.ts`. SETTINGS has a Profiles
box (colours + layout under a name). The HOME page (`src/start/`) is the landing page.
