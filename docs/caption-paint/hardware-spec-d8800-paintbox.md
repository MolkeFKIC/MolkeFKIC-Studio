# Hardware spec: what StudioCG mimics, and where each number comes from

Copied 30 Nov 2026 from the game UI rulebook (`ui/broadcast-ui-rules.md` in the Unity project files), sections
2b, 3 and 4, plus the raster notes needed to build an emulator. **Every limit the app enforces must trace to a line
here.** When a number is a guess or a stand-in, it is marked **[stand-in]**; replace it if a better source turns up and
note the source.

---

## 1. The shared raster (both machines output PAL)

- D-8800 mode uses its own grid of 1486 steps x 576 lines (section 2).

- **625-line PAL, 576 active lines**, interlaced: two fields of 288 lines, 50 fields a second (25 frames).
- **Display aspect 4:3.** Pixels are not square. Each machine has its own horizontal grid (below); the app keeps the
  machine's native grid internally and only resamples to square pixels for the screen view and for export.
- **Safe areas (EBU, 4:3):** action safe ~ 90% of width and height in the middle, title safe ~ 80% **[stand-in; the
  D-8800 brochure says "safe title masking" without numbers]**. Show both as toggleable guides.

## 2. 3M / Datavision D-8800 Graphics Generator (built: Stage 1)

Sources (all in `references/`, scans that are not part of the public repo): the full brochure scan `brochure_full.pdf` (RM-VD-8800-2), the font library sheets
FS-80 (`font_library_1.pdf`) and FS-79 (`font_library_2.pdf`), and the option sheets `logo_compose.pdf`,
`camera_compose.pdf`, `billboard_software.pdf`, `computer_interface.pdf`, `real_time_clock.pdf`. Also cited
earlier, not yet in the repo: the 1983 Broadcast Engineering comparison chart and the 1978 NAB marketing overview
(stablecross.com). Sold about 1977-1986, $28,990, two Intel 8080 processors.

Updated 30 Nov 2026 from MolkeFKIC's full-resolution scans. **[stand-in]** marks a number nobody has published.

| Area | Spec (source) | App behaviour |
|---|---|---|
| Horizontal grid | Characters defined in **35 ns steps** (brochure p.1) | PAL active line 52 µs / 35 ns = **1486 steps**. Raster **1486 x 576**, pixels on/off. One step is 0.517 of a line-height wide on the 4:3 picture. |
| PAL | Camera Compose: "16 to 400 TV scan lines (**PAL 16 to 460**)": a PAL machine existed | Scan-line counts kept as published on the 576-line raster. |
| Character height | 16 to 256 lines; smaller possible; logos 1 to 400 (PAL 460) lines (brochure, Logo Compose) | Library fonts only at their sheet sizes. |
| Made-to-order heights and faces | The sheet: "custom alphabets and logo fonts can be prepared to your specifications"; heights 16 to 256 lines (brochure), Camera Compose 16 to 460 PAL lines | **2 Dec 2026**: any face at 16-256 lines (28 heights). Library sizes render exactly as before; other heights read the tracing with bilinear smoothing **[stand-in]**. Seven made-to-order faces drawn from free look-alikes by `tools/make_order_fonts.py`: Futura Bold, Franklin Gothic, Helvetica Bold Condensed, Univers Bold (Arial-like stand-in), Times Bold, Times Roman, Rockwell Bold. |
| Boxes | Not on the D-8800. Its backgrounds fill whole scan lines (zones) | **Vision mixer boxes** (2 Dec 2026): a rectangle in one of the eight colours under the caption, standing in for the mixer's box wipe + matte generator **[stand-in: no source for exact mixer behaviour; hard edges only]**. |
| Size meaning | Not published. **Measured**: Standard Bold 28 in the "State Senate" photo has capitals **24 lines** tall (±1) | Size N: capitals = 0.857 N lines; descenders squeezed into the N − cap lines below the baseline. |
| Character width | 210 ns min (6 steps) to 8.94 µs max (255 steps) (brochure p.1) | Glyph widths come from the traced shapes. |
| Letter spacing | At least 105 ns (3 steps) "except where contiguous characters are desired" (brochure p.1) | Each face's own specimen spacing, never under 3 steps. |
| Fonts in memory | **4 at once (1 standard, 3 optional)** (brochure p.1) | Four FONT keys, each loaded with one face + size. |
| Font library | FS-80 lists 22 faces (FS-79 is the earlier, smaller list). The sheets are **printed specimens labelled "Similar to"**, not screen dumps | **2 Dec 2026: 9 more traced** (Cooper Black Italic 28/34/44, Data 70 28/34, Eight Ball 54, Free Style Handletter 34/44, Harry Obese Squeezed 36/44, Oldtimer 44, Serif Gothic Extra Bold 30/44/50/58, Tea Chest 44; Data 70, Harry Obese, Oldtimer and Tea Chest are capitals and figures only, as printed; the CBS eye and NBC "N" logo characters, Russian Helvetica and the joined-up Mandate Script are left out). The first 11 faces traced from the FS-80 300 dpi scan by `tools/extract_fonts.py`: Helvetica Bold (24/28/34/44), Helvetica Bold Italic (28/34/44), Standard Bold tabular (28), Spanish Helvetica (28), Eurostyle Bold Extended (24/34/44), Cooper Black (24/28/34/44), City Bold (34/44/64), American Typewriter Bold (28/34/44), Avant Garde Medium (16), Souvenir Demi (28/34/44), Harry Fat (44). |
| Character set | Upper/lower case, figures, punctuation, a shared set of standard symbols (© # + = ½ ¼ [ ] * < > • ° –). $ and ¢; **no £ or €** | Characters missing from a chip are refused with a message. Eurostyle's sheet omits F, I, O, T, U, V: O and I use the sheet's 0 and l; F T U V are unavailable. |
| Accents | Spanish Helvetica has lower-case á é í ó ú ñ only. Logo Compose **character combining** joins an accent to any letter of the same height | The FADA key (or Alt Gr + vowel) combines the Spanish acute with any face's letter: Á É Í Ó Ú and á é í ó ú everywhere. |
| Colour | **Eight colour keys: RED, MAGEN, BLUE, CYAN, GREEN, YEL, BLACK, WHITE** (console photo, brochure p.1); "character-by-character color control (eight)" | Exactly those eight, any character any colour. Signal level **[stand-in]**: 100% or 75% (setting). |
| Colorizer | "Colorizer/keyer" is an option; brochure photos show orange and tan backgrounds | Not built: no source says how it worked. |
| Backgrounds | **Not in our sources.** The brochure photos show horizontal coloured bands | Horizontal zones on any scan line, one of the eight colours each **[stand-in]**. |
| Key | Colorizer/keyer option | Any one colour can be the key: transparent in exports. |
| Edging | "Character edging (7 positions)"; **Video Outliner**: full edging, see-through characters, five drop-shadow effects ("one included in basic system") | Edge (offset) in 7 directions, drop shadow (continuous) in 7 directions, full outline, see-through. Which 7 directions, and offsets: **[stand-in]** all but straight up; size 1-16 lines (steps scaled to match). Scoreboard photo shows a continuous shadow ~4 lines deep. |
| Italics | 12.5° increments, forward or reverse, per character or whole font (Logo Compose) | Per row: 12.5° or 25°, either way **[stand-in: number of steps]**. Whole scan lines shift, so edges stair-step. |
| Flip | Horizontal "flip" (mirror) and vertical "flip" (upside down) (Logo Compose) | Per row: Mirror, Upside down. |
| Height reduction | 25% (every 4th line removed) or 50% (every other line), with normal, condensed or extended aspect (Logo Compose) | Per row: Height cut 25/50%; Width normal/condensed/extended (factors 0.75 and 1.33 **[stand-in]**). |
| Layout | 25 rows, 98 characters a row (24-32 typical), **10 tab positions**, auto centering line & page, auto lower third, designed-in safe title area | All enforced. Tab key jumps to the next of 10 editable positions. Line spacing default 11-12 lines, measured from the photos (row pitch 39-41 lines with a 28-line font). |
| Motion (Stage 2) | Vertical roll 10 rates + pause, up and down; horizontal crawl 10 rates + pause, right and left; blanking to blanking, defeatable with safe title masking; programmable roll/crawl masking 8 positions each; character or word flash; Animation Mode 10 rates, 3 to 20 pages a second; animation "line segment font" (brochure p.3) | **Built 30 Nov 2026.** Moves once per field (50 a second). Rates **[stand-in]**: roll 1, 2, 3, 4, 5, 6, 7, 8, 10, 12 lines a field; crawl 2 to 24 steps a field (about the same speed on screen as the roll rate); animation 3, 4, 5, 6, 8, 10, 12, 14, 16, 20 pages a second; flash 16 fields on, 16 off. Mask positions **[stand-in]**: the picture's eighths (8 edges each way). Text moves, background and colour zones stay still **[stand-in]**. Line segment font shapes **[stand-in]**: box corners, tees, cross, rules, bars and eighth-bars, laid out on the keyboard (q w e / a s d / z x c), contiguous. All the numbers are in `src/machine/motion-settings.json`. Key mix fade 0-3 s from the VP-2 (section 3). |
| Other options (not planned) | Billboard: 10 display rates, 12 to 360 pages an hour. Real-time clock: 19 formats, 0.1 s. Computer interface RS-232 300-4800 baud. Dual channel output with mix | Not part of StudioCG. |

### Measured against the brochure photos (`comparisons/`)

- **State Senate** (Standard Bold 28): row width ÷ capital height = 9.25 in the photo, 9.21 in StudioCG (0.4% off).
  Capitals 24 lines, row pitch 39-41 lines in both. Text fills less of the screen in StudioCG, as expected: the
  photo is NTSC (483 lines) and StudioCG is PAL (576).
- **Scoreboard**: the photo's face is not on either font sheet (a heavier condensed slab, likely a custom font).
  City Bold 44 condensed with a 4-line drop shadow is the nearest library match.
- Photo scale: about 1 scan line per pixel at 300 dpi, so heights are ±1 line.

### App extras in the CAPTION tab (MolkeFKIC, 3 Dec 2026: "do we really need pages?")

The tab works with **captions made of layers** instead of the machine's numbered pages (`src/caption/`,
`docs/caption-paint/caption-tab-layers.md`). These are working conveniences, not machine features, and none of them changes how a
letter, an edge or a colour is drawn:

- **One long canvas** for a roll: a text block can have more than 25 rows. The machine paged its message store; the
  25-rows-a-page limit is kept as a check that no more than 25 rows are on screen at once **[stand-in]**.
- **Layers that move on their own**: held text over a roll or crawl, after the brochure's "dual channel output with
  mix capability" option (two channels mixed into one picture) **[stand-in: how the option was operated isn't
  published]**. Layer order (a box in front of text) is the vision mixer's keying order.
- **A moving layer's start time**, a **sideways shift** of a text block on the 35 ns grid (the machine placed rows
  left, centre, right or on tabs), and the **timeline**.
- **Animation Mode is retired** in the tab (move a still in EDIT or the DVE instead). Old discs open with each page
  as its own caption, pixel for pixel (`npm run test:caption`), and old EDIT clips still play.


## 3. Chyron VP-1 (1983) numbers used as stand-ins

From the Chyron VP-1 Operator Manual (Jan 1983, MolkeFKIC's copy, Unity project files):
- 35 ns horizontal resolution; 64-shade palette (RGB 0-3), **8 slots per page**, changeable between pages.
- Background colour by scan line: bands start on any scan line; all 8 colours can be bands; no gradients or vertical splits.
- Edges: A single offset, B continuous drop shadow, C full border. Offset/shadow X −16..16, Y 1..16 (downwards only).
  Border X and Y 1..20. Edge colour = any palette slot.
- Italics slant −5..5, cancelled at end of each line. Default character space 6 px, line space 0.
- Margins: scan lines 30-452, pixels 100-1414 (NTSC numbers).
- One palette slot can be the key (transparent). Roll: waterfall (down) or scroll (up).
- No anti-aliasing: pixels on or off; softness only comes from the TV signal afterwards.
- Key mix: fade the whole caption in/out over 0-3 s (VP-2; use it for the D-8800 key mix too **[stand-in]**).

## 4. Quantel Paintbox (Stage 3)

Target machine: the **DPB 7000 "classic" Paint Box (1982)**, the TV machine. Later TV models (V-Series 1989, Bravo,
Esprit, F.A.T.) are used only where they confirm something the classic had. The **Graphic Paintbox** (GPB, GPB XL,
GPB 2) was a separate print machine (2560 x 2048 up to 5440 x 3712 working stores, 1920 x 1035 monitor) and is
**not** our target.

Sources: Quantel brochures supplied by MolkeFKIC from quantelpaintbox.com, saved in `references/paintbox/`
(`spread_01`–`04` DPB 7000 brochure c.1982; `spread_05`–`06` V-Series 4/89; `spread_07`–`08` Bravo; `spread_09`–`16`
Esprit / F.A.T. product guide; `gpb_*` Graphic Paintbox); MolkeFKIC's photos of DPB 7000/1 Fount Master disks and two
Library menu screens; Wikipedia, HCI Museum, an EEVblog teardown (via retrocomputingforum); Quantel patents (4a).

**Picture**
- **Frame store 720 x 576 PAL, stored as Y, Cb, Cr 4:2:2, 8 bits, plus an 8-bit key.** Confirmed for later TV
  models: Bravo spec "Digital sampling format: ITU-R 601 4:2:2:4 8 bits (Y, Cr, Cb and Key)"; V-Series 1989
  "CCIR 656 digital output ports to allow 4:2:2 component digital quality (CCIR 601) to be maintained". Product guide:
  colours "using the full 8-bit YUV colour range … over 16 million colours". For the 1982 DPB 7000 the brochure says
  only "inputs either in composite form or in RGB"; the 4:2:2 store there rests on Quantel's 1984–85 patents (4a).
  **Decision: StudioCG stores Paintbox pictures as 4:2:2 YCbCr, 8 bits, plus key.** Painting in RGB and converting
  on store is the stand-in; colour detail across is half the brightness detail, so hard colour edges bleed slightly.
- Pixels: 720 across the 4:3 picture → pixel aspect 1.0667 **[check: 702 active vs 720 total]**.
- Magnify: "temporarily magnify it to twice full size" (DPB 7000); later models zoom to pixel level.

**Painting (DPB 7000 brochure)**
- Pen on a touch tablet, pressure sensitive: "the more pressure is applied, the more paint is deposited"; "paint
  appearing on the canvas is denser where applied heavily and trails off as the pressure is relaxed". Later models:
  "pressure control of brush size, density and colour".
- **Five brush sizes** for each painting style.
- **App extras (MolkeFKIC, 3 Dec 2026, stand-ins, not machine features):** a **hardness** control per style (0 = the air brush's (1 - d²)² fall-off, 100 = hard with a one-pixel smooth rim; defaults keep the machine styles as they were) and a **solid** style (full colour in one pass whatever the pressure). The monitor can zoom (− / +, bars to move); exports are never zoomed.
- Modes: **Paint** ("paints mix when applied thinly, but as the pressure is increased, the newly deposited paint
  becomes opaque"), **Wash** ("paint laid down always remains translucent"; can lay a smooth wash over the whole
  canvas), **Shade** (tonal range controlled: tinting and shading), **Chalk** (adds texture), **Air Brush**.
- Brushes are stamps repeated along the stroke, either every few pixels or every few milliseconds; the airbrush is
  time dependent, so holding still builds up a solid blob (product guide 1.4, describing the same family).
- **Palette:** a stroke off the bottom of the tablet brings it up in the lower part of the screen: **35 colour pots**,
  a mixing area, a brush-size panel and a bar showing the exact colour. Paint can be mixed in the pots or picked
  straight off the picture. A sideways stroke off the tablet brings up the menu.

**Other DPB 7000 modes**
- **Graphics:** straight lines (elastic, fixed by pressing), rectangles, circles, ellipses, outline or filled; lines
  can be forced horizontal or vertical; grid of any size. Line width comes from the painting brushes.
- **Text:** fonts chosen by name or browsed from the library, typed on the keyboard or on an on-screen mimic keyboard;
  proportional spacing with kerning; or letters picked singly and stuck down like rub-on lettering. Drop shadow and
  blind embossing. **Fonts (Fount Master disks, 1983–85):** Times New Roman, Photina, Photina Italic, Rockwell, Gill
  Sans Bold, ITC American Typewriter Medium, Univers 65, ITC Garamond Book, ITC Avant Garde Gothic Bold, ITC Souvenir
  Bold. The V-Series' six standard faces match: Times Roman, Rockwell Roman, Photina Roman, Photina Italic, Gill Sans
  Bold, ITC American Typewriter Medium.
- **Cut and paste:** cut-outs drawn round any area, hard or soft edged (airbrush edge), moved live, mirrored, resized
  and rotated with a separate joystick, then "stuck".
- **Stencil:** any cut-out shape, hard or soft, used as drawn or reversed. In the app: PASTEUP "to stencil" turns the cut-out or type on the pen (with its edge style) into the stencil; DRAW STEN paints one by hand.
- **Fill (app extra, stand-in):** GRAPHICS fill / grad fill / key out flood a joined area (4-way, within a tolerance, `fillTolerance` in `src/paint/settings.json`). The Paintbox's own fill isn't documented; this follows period paint programs. Grad fill is a straight shade between two colours, rounded with a little noise so 8-bit steps don't band.
- **Layers and comforts (app extras, MolkeFKIC, 3 Dec 2026; not machine features):** layers (pictures, editable text, paint) float above the frame store while you work, each with its own mask, crop, perspective / warp shape, opacity, lock, "fill the layer below" and a mix of normal / multiply / screen / add. They are drawn by the graphics card on screen and **pressed into the one 720 x 576 Y Cb Cr 4:2:2 + key store (`Store.stick`) before every export, save and Add to edit**, so the output and colour limits are the machine's. Mixed layers are worked out over the picture first, then handed to the store at each pixel's cover. Also screen-only: safe areas (action 90 %, title 80 %, `safeArea` in settings.json, the common EBU-style figures used as a stand-in), a tracing picture, a centre cross, working areas (full frame; 16:9 = 720 x 432; square = 540 x 576 stored, square on screen; lower third = 720 x 192; `canvasAreas`; exports of an area are cut from the store, never resampled), exact hex / wheel colours (stored at 4:2:2, so they may shift a hair), 50-step undo with redo and a History list (`undoDepth`), arrow nudges (`nudgeBig`). Round 2 (3 Dec 2026, also app extras): a select box / lasso (with invert) that every tool keeps inside, alongside the machine's stencil; GRAPHICS fill, grad fill, key out and shapes on layers; layers saved in the library and in a `.mfpaint` project file; PASTEUP cuts see the layers and "to layer" makes a cut-out a layer (stick and smear still press straight into the store, the machine's way); layers to EDIT / CAPTION. Every export is still flattened into the one store first.
- **Library:** about 200 pictures on the Winchester disc; browse shows 12 at a time; search by title.
- **Menu (from MolkeFKIC's Library screens):** left column PAINTING, GRAPHICS, EFFECTS, PASTEUP, ANIMATION, LIBRARY; grey
  keys, pink for the selected key, blue for the text-font field, small sans capitals. (EFFECTS, PASTEUP and ANIMATION
  are later than the 1982 brochure; the screens are a later classic software release.)
- How the brushes worked inside is **not published**: the brush engine is a careful imitation, judged by eye against
  period frames.
- **Classic TV menus, the primary layout reference:** frames from a video of a working classic Paintbox
  (youtu.be/C2cNIkBqYsA), in `references/paintbox/classic_video/`.
  - Menu strip: a dark charcoal band across the bottom of the picture. Light grey keys with black sans labels. The
    mode column is in capitals (PAINTING, GRAPHICS, EFFECTS, PASTEUP, ANIMATION, LIBRARY) and the sub-keys are lower
    case. **Salmon pink = selected; green = a numeric value (height 44, kern 0, space 0); blue = the text/font field.**
    A numeric pad sits at the right (inc, dec, the value, 0–9, arrows, minus, C).
  - **Palette (`classic_03`, `classic_06`): exactly 35 pots, 7 columns x 5 rows** (matches the 1982 brochure), then a
    wide white mixing area, then **5 brush-size keys** stacked as squares with a growing dot (matches "five brush
    sizes"), then a tall bar showing the current colour. The airbrush in the mixing area shows soft round dabs that
    mix where they overlap.
  - PASTEUP: cut, paste, smear, stick, tack, text; flip, tumble, rotate 90, original, prspctve, H / V; outline,
    surround, solid, shadow (colour swatch, direction arrow, offset 4), emboss, live video; picture, stencil. Stencil
    keys: DRAW STEN, USE STENCIL, save picsten, display sten, old / new, reverse sten, wipe pic, restore pic, USE GRID.
  - Text (PASTEUP > text > compose): font name in the blue field; height, kern and space values; an on-screen keyboard
    (A–Z or 0–9 and symbols), with upper, lower, other, clear, end, space, rubout and arrow keys. Faces seen: M.L.S.H.
    Futura Bold and Photina, set at height 44 and 72. The characters are anti-aliased, with soft edges.
- **Menu layout reference (stand-in):** frames from a video of a working Graphic Paintbox 2
  (youtu.be/VU3kNgTDZwA), in `references/paintbox/gpb2_video/`. Print machine, 1990s software, so use it for the
  visual language only: a strip along the bottom of the screen; mode column on the left (Painting, Colour, Masks,
  Library, Pasteup, Setup); key grid of grey-blue boxes with dark lowercase labels; selected key pink; editable values
  in lilac fields; a status line with the job and picture name; a large colour swatch at the right. Its Painting menu
  shows the brush controls laid out as: brush type (airbrush, spray), size presets **big / 2 / 4 / 8**, a numeric
  size, **density 0..100%**, **mix 0..100%**, pickup, restore, rev paint. The palette is a grid of pots with a mixing
  area to the right. For the 1982 TV machine, menu names come from the DPB screens instead (PAINTING, GRAPHICS,
  EFFECTS, PASTEUP, ANIMATION, LIBRARY).

### As built in Stage 3a, and the stand-ins (30 Nov 2026)
Measured or sourced: 720 x 576 store, 4:2:2 Y Cb Cr at ITU-R 601 studio levels (Y 16-235, C 16-240) plus an 8-bit
key; 35 pots (7 x 5); five brush sizes; paint / wash / shade / chalk / air brush; magnify x2; library of 200, browsed
12 at a time; menu strip from line 424, rows every 24.1 lines, keys 19.6 lines tall, columns at 24 / 158 / 238.5 / 319
/ 507 / 614.5 (all measured off `classic_video/`); key colours sampled from the same frames (strip #2b2c28, keys
#c6c7c2, selected #f2948a, values #86b07f, font field #94b6fe); starting pots sampled from `classic_03`.
Stand-ins (all in `src/paint/settings.json`, judged by eye, never published):
- Brush diameters 3, 6, 12, 24, 40 lines. Pressure curve: opacity = (pressure ^ 1.6) x 1.15, so heavy pressure is
  solid and light pressure mixes. Mouse counts as pressure 0.85.
- Wash moves the colour fully and the brightness by 25%, so detail always shows through. Shade moves brightness only.
- Chalk: a fixed procedural paper grain; light pressure catches only its peaks.
- Air brush: soft round dabs at 50 a second while held, flow 8% of pressure each.
- Paint values are rounded to 8 bits with a random threshold so thin coats still build up (the store is 8-bit).
- Text height: capitals are 0.94 x the HEIGHT value (measured 0.93 to 0.95 off two video frames). Type is drawn
  smooth-edged, as on the machine, with free look-alike faces (docs/project/licences-and-sources.md).
- PASTEUP styles: what solid / outline / surround / shadow / emboss did is inferred from their names and the
  product guide ("Solid, drop shadow, outline, surround and emboss styles can be applied to each cutout").
- Size and angle of cut-outs are set on the number pad or with the mouse wheel; the real machine used a joystick.
- "video in" grabs a still from a picture file, standing in for freezing a live input.
- Eraser (2 Dec 2026, MolkeFKIC's request): "erase" paints the picture back to black with the key off, "restore" paints
  back the last saved picture (the GPB2 menu above lists "restore" among its brush controls; the classic machine's
  equivalent is not documented). Both use the chosen style's shape, size and pressure; the pen's eraser end rubs out.
  It writes through the same 4:2:2 store, so nothing about how paint is stored changes.
- Not on the real machine but kept for working comfort: undo (Ctrl+Z), the one-line help bar under the monitor,
  keyboard shortcuts (Space menu, P palette, 1-5 brush size).

### ANIMATION (Stage 3b, 30 Nov 2026): what is sourced and what is a stand-in
Sources are thin: no manual or screen grab of the classic ANIMATION menu has been found yet.
- Sourced: animation was added to the Paintbox in 1983 (Wikipedia; quantelpaintbox.com history). The DPB 7000
  brochure: "superb cell animation", "computer-assisted animation, allowing, for example, oil barrels on a graphic to
  grow, ships to sail and our squirrel to stroll", and "frame-by-frame animation directly on the Paint Box". A 1990
  "Ramcorder" add-on stored 12 seconds of video (quantelpaintbox.com history). PAL plays 25 frames a second.
- Built: frames in the store, at most 300 (12 seconds, after the Ramcorder: stand-in); next / back / first / last /
  go to frame; copy, blank and delete frames; ghost (onion skin: the frame before, after or both, 30% by default,
  5-80% on the pad, optional red/green tint so before and after can be told apart; added 2 Dec 2026 at MolkeFKIC's request)
  and flick (hold to see the previous frame): both are standard animators' aids, stand-ins for whatever the machine
  offered, and screen only (never in exports); play at
  25 frames a second with each frame repeated 1-25 times, loop; computer-assisted moves: a cut-out (or text) slid from
  a "from" pose to a "to" pose over N frames, changing position, size and angle in straight steps (stand-in: the
  brochure gives no easing or path detail).
- Export: every frame as a 1536 x 1152 PNG plus the timing file, in one .zip.
- **Wanted:** any video or manual page showing the classic ANIMATION menu, so this can be matched by measurement.

## 4a. DVE / Mirage sources for Stage 4 (collected 30 Nov 2026; read in full for `docs/dve/dve-research-and-effects-spec.md`)

- **US 4,665,433**, Quantel, filed 25 Mar 1985, inventors Hinson and Greenhalgh: *Video signal processing with
  filtering to account for picture compression*. Read side: each output pixel is traced back to the input picture and
  built from the 4 nearest stored pixels. When a picture is shrunk by about 2:1 or more, an adaptive filter softens it
  first so it doesn't shimmer. It suggests working out the geometry for only every 8th pixel of every 8th line.
  Luma 13.5 MHz, U and V 6.75 MHz. (patents.justia.com/patent/4665433)
- **EP 0171829**, Quantel, priority GB 16 Aug 1984: a keyer that keys on a range of Y, U, V values picked with the
  stylus; 8 bits per component. (data.epo.org)
- **GB 2158671 and US 5,150,213**: cited by a 2026 fan recreation (Paintbox Collection 2, quantelpaintbox.com) as the
  Mirage's "write side" method: an address lattice for every 8th pixel of every 8th line, shapes that morph ("ooze")
  between stored end points, rotate, perspective, then each source pixel is splatted onto the output, so overlaps go
  see-through. **Not yet checked against the patent texts.**
- **Quantel Encore Operating Instructions MA 2015587-005 Iss C**: cited by the same recreation for the Mirage/Encore
  panel, menus, end points and way points. We do not hold a copy.
- The recreation itself (macOS only, non-commercial licence) is a reference for behaviour, not a source of numbers,
  and we don't copy its code. It paints at 1920 x 1080 16-bit, which is **not** what StudioCG does: we keep the
  machines' own PAL resolution (MolkeFKIC, 30 Nov 2026).

## 5. The preview (both modes)

A toggle shows the picture as a PAL TV would: horizontal chroma blur (colour smears more than brightness), slight
chroma delay, broadcast-safe levels (16-235). **No scanlines, CRT curve or VHS** in the preview by default (the game's
rule: those belong to the viewer's TV). This matches the game's own Broadcast pass, so what MolkeFKIC sees is what players get.
Export is always the clean picture; the game adds the transmission look itself.

## 5a. TV Chain mode

The TV Chain mode's limits don't live here: every value, range, source, confidence and stand-in flag is in
`docs/tv-chain-spec.json` (one entry per research-report row), explained in `docs/tv-chain/spec-table-guide.md` and checked by
`npm run check:spec`. Stand-ins there carry `stand_in: true` and a reason, the same rule as this file's **[stand-in]**.

## 6. Game preset palettes (8 slots each, all on the 64 grid)

Not used in D-8800 mode any more (the machine had eight fixed colour keys). Kept for Paintbox mode.

| Preset | Slots |
|---|---|
| Home Green | `#000000` `#005500` `#00AA55` `#AA0055` `#FFFF00` `#FFFFAA` (cream on the grid; the game's `#F0F0C8` is off-grid) `#FFAA00` `#FFFFFF` |
| Late Night | `#000000` `#000055` `#5500AA` `#AA00FF` `#AAAAFF` `#FFFF00` `#FFAA00` `#FFFFFF` |
| Dead Air | `#000000` `#000055` `#AA00FF` `#FF0000` `#FFFF00` `#AAAAAA` `#555555` `#FFFFFF` |
| Appeal | `#000000` `#000055` `#FF0000` `#AA0000` `#FFFF00` `#AAAAAA` `#555555` `#FFFFFF` |
| Champagne | `#000000` `#5500AA` `#AA00FF` `#FFAA00` `#FFFF55` `#00AA55` `#AAAAFF` `#FFFFFF` |

Named colours the game uses (moved here from the project notes, 4 Dec 2026): Bottle Green `#005500`, Band Green `#00AA55`,
Strap Magenta `#AA0055`, Select Yellow `#FFFF00`, Cream `#F0F0C8` (off-grid, used in code), Gold `#FFAA00`, Broadcast
Purple `#AA00FF`, Deep Violet `#5500AA`, Night Navy `#000055`, Lilac `#AAAAFF`, Signal Red `#FF0000`, Cyan `#00FFFF`,
black, white.

Colour rules from the game's style guide: purple and green never share a zone edge (PAL smears them grey); red text on
purple is banned (chroma bleed); at most two yellow elements on a screen.
