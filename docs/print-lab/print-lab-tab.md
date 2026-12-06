# PRINT LAB tab (2 Dec 2026)

MolkeFKIC asked for a print and photo lab (project chat, 2 Dec): 1985-95 photo prints, instant pictures, newspapers,
posters, photocopies and faxes, for in-game textures (pub posters, photos on the wall, newspapers) and for his
videos, researched first and correct to the period.

**Where the numbers live:** `docs/print-lab-spec.json` (124 rows, 46 sources; 56 / 30 on 2 Dec). The engine reads every number from it
(`src/print/spec.ts`); `npm run check:spec` runs `tools/check-print-spec.mjs`, which fails if a row has no source and
isn't labelled a stand-in, or if the engine asks for a row that isn't there. Hover any control in the tab to see its
row: the source, or "STAND-IN" and why.

**Golden outputs:** `npm run test:print` renders every recipe plus each process's defaults on a fixed scene and
compares them with `docs/print-lab/golden.json` (bit-identical, same rule as the TV Chain). Re-record only for a
research or maths change MolkeFKIC approved: `npm run test:print -- --record`. `-- --png <folder>` also writes the pictures.
The TV Chain's own `npm run test:golden` is untouched (the tab adds files; it changes no chain, caption, paint or
audio code).

## The five processes, in the real order

| Process | What happens | Main sources |
|---|---|---|
| 35mm print | lens (softness, fall-off, colour fringes) → film layers (curve; grain from RMS granularity scaled per pixel by Selwyn's law) → date back's LCD → dust on the negative (prints white) → minilab exposure: average density of each layer (LATD), pulled toward grey by the correction slope, then the operator's density and colour buttons → paper curve → border → dye fading | Kodak E-7022, E-7023, E-26 (grey-card densities); Fuji AF3-202 and Kodak AS-75 (RMS = 48 µm aperture at D 1.0); Selwyn 1935; Pako US 4168120 (integration to grey, subject failures); Kodak E-19 (paper surfaces); print sizes (ISO 1008 enprint); Wilhelm 1993 and CCI 16/5 (fading) |
| Instant | frame and image sizes, film speed, development time and temperatures from the T-600 data sheet; tone, casts and the wheel are stand-ins | Polaroid T-600 sheet; Wikipedia list of Polaroid cameras (SX-70, Spectra, Captiva) |
| Press | screen drawn dot by dot at the ruling and angles; dots grow on the press (gain); plates off register; inks multiply on the paper | 85 lpi newsprint (Wikipedia, SNAP via Ma 1996); Link 1985 (65-150 lpi, coarser gains less); Wikipedia halftone (where dot shapes join) |
| Photocopy | lens → drum charge → development (hollow solids without an electrode) → toner, streaks → fuser; repeats for each generation | US 3011474 (1961, edge development) |
| Fax | CCITT T.4 Group 3: 1728 pels across 215 mm, 3.85 / 7.7 lines per mm, 1-bit; header line; line errors; thermal paper fading | RFC 804 (T.4 draft, 1981); NAA and PSAP on thermal paper |

## More film looks (4 Dec 2026)

MolkeFKIC asked for many more film looks, especially colour stocks and black and white. Added: **55 film stocks** (66 in
all), **103 recipes** in seven new groups (Colour film, Light and lab, Slide film, Black and white, Darkroom B&W,
Odd formats, Expired and cross-processed), and a new **Film, light and processing** box. The 2 Dec recipes go through
exactly the same code and stay bit-identical (`npm run test:print` checked the 43 old outputs before the 103 new
ones were recorded).

| New piece | What it does | Rows |
|---|---|---|
| A film's own character | Optional per-stock contrast, per-layer contrast (colour that changes from shadows to highlights, so the minilab's grey correction can't remove it), spectral cross-talk, latitude, grain clump size | `P.stock.*` |
| Negative size | 35 mm, half frame, 110, Disc, 120 (6 x 4.5, 6 x 6, 6 x 7): a smaller negative is enlarged more, so Selwyn's grain and the lens blur grow by themselves | `P.neg.formats` |
| Light | Household bulbs (computed: 2850 K vs 5500 K black body through CIE 1931 into sRGB), strip lights (stand-in), tungsten-balanced film | `P.light.cast` |
| Push / pull, expired | Rated faster and developed longer; years past the date (fog worst in the blue layer, speed and contrast lost) | `P.neg.push`, `P.neg.expired` |
| Slide film | Positive film (steep curve, narrow latitude) printed on Ilfochrome or Type R with no auto-correction, so casts stay; or shown on a lightbox; or cross-processed in C-41 | `P.slide.*` |
| B&W | How each film sees colour (T-Max less blue; Technical Pan and SFX extended red; infrared with halation), lens filters 8 / 21 / 25 / 11, darkroom papers at ISO R grades 0-5 from Ilford's Multigrade IV sheet, fibre / warm / cool / sepia / selenium / lith, test-strip exposure, silver ageing (base stain, no dye fading) | `P.bw.*`, `P.neg.halation` |

**Measured (from sheets):** Kodak RMS granularity for T-Max 100 / 400 / P3200 (8 / 10 / 18, F-32), Plus-X (10, F-8),
Technical Pan (5, P-255); Fuji Velvia (9) and Reala (4); Ilford's ISO R per grade; the 110 and Disc frame sizes; the
bulb colour. **Leads, not sheets** (cacreeks.com tables): RMS for Kodachrome, Ektachrome, Agfachrome, Konica Chrome,
Ektar 25. **Stand-ins (labelled):** every film's colour character, Ilford and Agfa B&W grain (Ilford prints none),
push and expiry rates, slide and reversal paper curves, filter transmissions, paper tones and toning, infrared.
A period Kodak or Ilford data book from MolkeFKIC would replace many of them.

## Honest gaps (stand-ins, labelled in the app)

- **Grain of the 80s/90s consumer colour films.** Today's sheets give Print Grain Index, which can't be converted to
  RMS. The RMS numbers per stock are stand-ins ordered by speed and by today's PGI. Kodak Tri-X (17) and T-Max 400 (10)
  are Claude's recollection of the B&W sheets. A period Kodak or Fuji consumer data book would settle it.
- **Curve shapes.** Negative gamma 0.6, paper contrast 2.7, D-max per surface and the orange mask are typical values;
  the data sheets show them only as graphs.
- **Minilab step sizes and slope.** The Pako patent explains the method but its numbers are in figures we couldn't
  read. One button = 0.1 log E and 0.8 correction are stand-ins.
- **Fading rates.** Wilhelm's per-paper years weren't readable; the rates and which dye fades first are stand-ins.
- **Instant tone and casts, newspaper dot gain (30 points), total ink (260 %), ink densities, copier optics, fax photo
  mode.** All stand-ins with reasons in the spec.
- **Art controls (not measured):** flash, chemistry marks, frame grime, show-through, drum streaks and all the wear
  (creases, pin holes, corners, mug ring, smoke).

## Using it (for MolkeFKIC)

1. PRINT LAB on the top bar. Open picture… (or drop a PNG / JPEG on the monitor).
2. Pick a recipe (141 period looks; type in Find to shorten the list, or press [ and ] on the picture to step
   through them). It only sets the controls, so change anything after.
3. Before / Wipe / After to compare (drag on the picture).
4. **Save PNG…** at the dots per inch in the Save box (300 is plenty for a Unity texture; halftones want 600+).
   **Add to edit** puts it in the EDIT tab's bin (through the EDIT tab's own `addToEdit()`, `src/edit/inbox.ts`).

## Files

`src/print/`: `image.ts` (picture maths, seeded noise), `spec.ts`, `film.ts`, `instant.ts`, `press.ts`,
`office.ts` (photocopier and fax), `wear.ts`, `glyphs.ts` (date-back digits, fax dot-matrix letters), `engine.ts`,
`presets.ts` (the recipes), `worker.ts`, `ui.ts` (the tab). `tools/print-golden.ts`,
`tools/check-print-spec.mjs`.
