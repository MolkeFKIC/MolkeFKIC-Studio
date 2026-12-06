# The CAPTION tab (rebuilt 3 Dec 2026)

MolkeFKIC, 3 Dec 2026: the owner loves the caption output and its limits, but getting around the tab was "a nightmare", and pages
made animation and credits hard work. "Do we really need pages?" So the tab now works with **captions made of
layers**, while every pixel still comes from the D-8800 machine code in `src/machine/`.

Options page with the reasoning: https://claude.ai/artifact/VFby2H2nGqEXMZuvEkRVZD (project file
`caption/caption-ux-options.html`).

## The model (`src/caption/doc.ts`)

- A **Caption**: 4 font chips, background colour, key colour, tab positions, key mix in / out, hold, styles, and
  **layers** (bottom first).
- Layers: **text** (rows, first row line, line spacing, sideways shift, its own motion: hold, roll or crawl at the
  machine's rates, mask, start time), **band** (whole scan lines, full width: the generator's zones) and **box** (the
  vision mixer's box).
- `layerPage()` turns a text layer into an ordinary machine page, so layout, glyphs, edges, Logo Compose, flash,
  roll and crawl are the machine's own functions. `pageToCaption()` converts an old page; `readCaptions()` reads
  version 3 files (captions), version 2 (a disc of pages) and version 1 (one page).

## Drawing (`src/caption/render.ts`)

`prepareCaption()` lays out and draws each text layer once; `captionField(pc, f, raster)` draws field `f`: background,
then each layer bottom up (bands, boxes, text moved by `overlay()` from `src/machine/motion.ts`). `parked: true` is the
editor's view (everything where it is laid out, with the editor's scroll of moving layers). The caption's own length
is until the last moving layer has gone (or its hold). `src/machine/live.ts` plays a caption in EDIT (`mode:
'caption'`), stretched to any length.

## The tab (`src/caption/console.ts`)

Keys strip above the monitor (font keys, colour keys, Text / Move / Box / Band tools), the monitor with its overlay
(row ruler, ghost slots for every row and the next one, selection, handles, roll windows, "more rows below"), the
timeline under it (play, scrub, one bar per layer, key mix), and boxes: Captions, Layers, Selected layer, Rows,
Motion, Caption, Fonts, Paste rows, Styles, Export, Monitor.

## The guard

`npm run test:caption` (`tools/caption-golden.ts`, `docs/caption/golden.json`): every template and a set of pages
using every edge, Logo Compose setting, flash, zone, box, tab, roll, crawl, mask and key mix, hashed bit for bit;
the same pages opened as captions must give exactly the same pixels (still, every sampled field, EDIT live frames,
woven frames); plus recorded layer captions and checks that a held layer never moves while a roll moves under it.
Re-record only for a change to the machine MolkeFKIC approved.

## Pictures from PAINT (logo layers)

`addToCaption({ name, data, width, height })` in `src/caption/inbox.ts` (RGBA covering the whole 4:3 frame; alpha
under 128 is see-through) adds the picture to the caption on screen as a **logo layer**: every 35 ns step and scan
line takes the nearest of the eight colour keys, cropped to what shows, and it can be dragged with Move. After the
Logo Compose and Camera Compose options, which kept logos as the machine's own colour-keyed cells **[stand-in]**.
