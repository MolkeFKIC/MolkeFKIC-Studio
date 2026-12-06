# Licences and sources of what ships in MolkeFKIC Studio

## Letter shapes (`src/fonts/library.json`)
Traced by `tools/extract_fonts.py` from MolkeFKIC's 300 dpi scan of the 3M D-8800 Font Library sheet RM-V-D8800-FS-80
(about 1980). The sheet prints each face as "Similar to" a commercial typeface (Helvetica Bold, Cooper Black and so
on). No font software is copied: these are bitmaps traced from a printed specimen of a 1970s caption generator's
library. The app shows them under generic style names (Swiss Bold, Soft Serif Black and so on); the sheet's own
"Similar to" names stay only in the `similar` field as a research record. Typeface designs are not protected in the
US, and UK and EU design protection for a typeface ends 25 years after it was first marketed, so these 1950s-70s
designs are very likely free to use as bitmaps (not legal advice; MolkeFKIC can also drop their own licensed fonts in later).
**Before the public release, have someone who knows type law confirm this** (outlines and font software can carry separate rights), or
rebuild these faces from open fonts with `tools/make_order_fonts.py`.

## Made-to-order caption faces (`src/fonts/made-to-order.json`)
Bitmaps drawn by `tools/make_order_fonts.py` from free fonts: Jost Bold, Tinos, Tinos Bold, Arvo Bold, Liberation Sans
Bold (already in `public/paint-fonts/`, licences there) and Libre Franklin Bold and Archivo Narrow Bold (SIL Open Font
License 1.1, files and licences in `tools/font-sources/`). Only the bitmaps ship in the app.

## Paint mode typefaces (`public/paint-fonts/`)
The machine's own faces (Monotype / ITC / Linotype: Times, Photina, Rockwell, Gill Sans, Futura, Univers, Garamond...)
are commercial, so PAINT mode ships free look-alikes under open licences, each with its licence in
`public/paint-fonts/licences/`: Jost Bold (Futura), Crimson Pro and Italic (Photina), Tinos and Tinos Bold (Times),
Arvo Bold (Rockwell), Liberation Sans Bold (Univers 65), EB Garamond (Garamond Book): SIL Open Font License 1.1,
Tinos: Apache 2.0. Files from the @fontsource npm packages (Latin subset) and Debian's fonts-liberation2.
No free face is close enough to Gill Sans, Avant Garde, American Typewriter or Souvenir, so those are left out.

## Teletext characters (`src/chain/extras/teletext-font.json`)
The TV Chain's teletext decoder draws its letters from a 5 x 9 dot matrix sampled from **Bedstead** by bjh21
(https://bjh21.me.uk/bedstead/), which its author dedicated to the public domain (CC0-1.0). Bedstead is a re-drawing
of the teletext character matrix; no chip ROM was copied. The mosaic blocks are drawn by the decoder code itself.

## Brand lettering
Anton (SIL Open Font License 1.1, `public/paint-fonts/anton-latin-400-normal.woff2`) for the MolkeFKIC Studio title
bar, matching MolkeFKIC's banner.

## DVE Modern extras: gl-transitions (`src/dve/modern/`)
The DVE tab's "Modern extras" transitions (443 of them, added 3 Dec 2026) are the GLSL shaders of the gl-transitions
collection, npm package `gl-transitions` 3.5.0, MIT licence ("Copyright (c) 2017-present gl-transitions contributors"),
https://github.com/gl-transitions/gl-transitions. Only the MIT ones that need no extra picture are used (two BSD ones
and two that need a texture are left out). Each keeps its author and licence in `src/dve/modern/catalog.json` and the
app shows them in the effect's settings box; the licence text is `src/dve/modern/LICENCE-gl-transitions.txt` and is
shown in the app (Modern extra settings > Licence). Rebuilt by `tools/build-modern.mjs`, checked by `npm run test:modern`.
The DVE's built-in luma wipes (`src/dve/lumas.ts`) are our own code. Luma packs found online were not bundled: KDE
"Several Wipe Effects" (CC0) and the Shotcut five-luma pack (CC-BY 4.0, credit the author) are fine to open yourself
with "Open a luma…"; other packs had no licence.

## App code
Written for this project. Built with Vite, TypeScript and Electron (MIT licence).

## FFmpeg (Windows app, `resources/ffmpeg/`)
The TV Chain opens and writes videos with FFmpeg, run as a separate program (never linked into the app). The installer
bundles the LGPL build (no GPL parts such as x264) of FFmpeg 8.1 from BtbN/FFmpeg-Builds
(`ffmpeg-n8.1-latest-win64-lgpl-shared-8.1.zip`, picked from the release list by the GitHub build), with its licence file
`FFMPEG-LICENSE.txt` beside it. FFmpeg's source code is at https://ffmpeg.org and the exact build scripts at
https://github.com/BtbN/FFmpeg-Builds. Because the LGPL build has no x264, MP4 export uses the best H.264 encoder that
FFmpeg finds on the PC (graphics-card encoders, Windows' own Media Foundation encoder, or OpenH264); ProRes (MOV) and
FFV1 (MKV) are FFmpeg's own and always there.

## Product and brand names (public release, ticket #74)
The app names what it emulates by description, never by a maker's product name: the Computer tab's machines
("Retro 16-bit Graphics Computer"), the Texture tab's consoles and palettes, the Print Lab's films and instant films,
and the caption and paint typefaces. The real product each one is modelled on stays in the research files as a
citation (spec `sources`, the Print Lab spec's `based_on`), because that is where its numbers come from. Names of
formats and standards (VHS, Hi8, Betacam, NICAM, PAL, CGA / EGA / VGA, K-14, E-6, IFF) and of programs we export to
(Unity, Blender, Aseprite, Photoshop, Premiere, Resolve) are kept: they say what a file works with, with no logos and
no claim of endorsement.

## Not in the public repo
`docs/references/` (brochure scans, font sheets, paint-system brochure spreads and video frames) and
`docs/comparisons/` are other people's copyright, so they are not published. Where a doc names a path under
`references/` or `comparisons/`, it is citing one of those scans.

