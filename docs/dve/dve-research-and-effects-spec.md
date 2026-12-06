# DVE tab: research and effects spec (2 Dec 2026)

The DVE tab emulates the **digital video effects machines and vision mixer wipes of 1985-1995** (the ADO, A53-D,
Kaleidoscope, Mirage/Encore era) so MolkeFKIC can make period moves and transitions on the studio's own pictures
(captions, paint, video) and export them to Unity or into the EDIT tab. Names of real machines appear only in these
docs, never in the app (CLAUDE.md rule). Source rule: period documents first, then Claude's research, then Google
notes as leads only. Every number the engine uses is in `docs/dve-spec.json` with its source and a confidence;
stand-ins are labelled there and in the app's hover tips. `npm run check:spec` checks the file.

## 1. Sources actually read

| id | Source | Route | What it gave |
|---|---|---|---|
| ado-og-1984 | Ampex ADO Operator's Guide, cat. 1809551-03, May 1984 (bitsavers) | period document | The operator's model: 8 x 6 unit picture, X ±4, Y ±3, Z, size, source aspect (negative = mirror), Rotate 3D in turns (1.0 = 360°, 0.0001 steps), axis select, locate, perspective 0-10 with default 0.06 (viewing distance 16.67 units, about 46° field of view), skew, border width 0-3.0 (3.0 = no picture left), border hue/sat/lum, crop to the 8 x 6 bounds, keyframe flags (freeze, source A/B, mirror X/Y, cube, Y blur, interlace frame/field/auto), paths **Smooth / Linear / Hold** plus **Break**, durations in seconds and frames with one-frame steps, run forward/back, pauses, mosaic with separate H and V block size, solarisation/posterisation, light source and shadow, auto cube. Pp. 1-1 to 3-28 read verbatim; later pages (3-29+, mosaic and solarise detail) not reachable. |
| bme-1986-06 | BM/E June 1986, NAB '86 report, p. 36-39 | period document | Machines on sale in 1986 and their features: ADO 1000 (30 preset effects: flips, tumbles, rolls, mosaics, mirror, blur, posterisation, solarisation, luminance reversal, A/B), A53-D (perspective, 3D rotation, variable axes, inside and outside borders, field/frame freeze, crop, solarisation, 24 on-line effects), Kaleidoscope (component digital, 1-4 channels), Mirage/Encore (light sources, custom 3D shapes), NEC DVE System 10 (cube making, tearing, unlimited key frames), Quantafex (wipes and splits, keyframe pause, strobe rate), Eclipse (curved wall, barrel), ALTA Cygnus (freeze, strobing, colourisation, posterisation, mosaic). |
| be-1990-bg | Broadcast Engineering 1990 Buyers' Guide (A53-D ad; A.C.E. Arena switcher ad) | period document | A53-D: **Warp effects: page turns, circles, bursts and splits**, 3D rotation with perspective, full bandwidth key channel, drop shadows, variable opacity of picture and shadow, shadow fly-by, linear keyer per channel in the combiner, **4:2:2:4 processing**. Switcher: dual pattern generators with **89 wipes including rotary**, four linear key layers, DVE event recall. |
| be-1986-06 | Broadcast Engineering June 1986 (A53-D ad) | period document | Dual channel option, 24 on-line effects. |
| a53d-sport | A53-D SPORT for DOS User Guide (Video Systems Inc., 9100-0063-01) | period document | 24 on-line effects, 16 keyframes in a corner-pinning effect, aspect / skew / global locate / global rotate, all parameters interpolated together. |
| dpe5000-1979 | Quantel DPE 5000 brochure (1979) | period document (before our window, the ancestor) | Compression from full size to zero, expansion to 4x, squeeze on one axis, flip = squeeze to zero and back, freeze, push/pull, wrap around, borders. |
| smpte-wipes | SMPTE wipe codes as listed in W3C SMIL 2.1 Transitions and Microsoft DirectShow "SMPTE Wipe" | Claude research (later documents that copy the SMPTE 258M / CMX list) | Code numbers 1-353 and their shapes; modifiers border width, border colour, softness, offset, replicate, scale. SMPTE 258M itself is not in the project files. |
| wiki-mirage, wiki-dve | Wikipedia: Quantel Mirage, Digital video effect | Claude research | Mirage 1982 (texture mapping onto 3D shapes, spinning globe, morphs); Kaleidoscope 1988. |

Not reachable this session (blocked or failed): the ADO service manual (sampling and filters), the ADO 1000
brochure, the Grass Valley switcher manuals and 1991 dictionary, DVEous notes, the A53-D operations manual. Where the
engine needed something these would have given, it uses a labelled stand-in (section 4).

## 2. What the period machines had in common (the model the app follows)

- **One flat picture per channel, moved in 3D.** Position, size, aspect, 3-axis rotation about a movable axis,
  perspective, skew, crop, border, all keyframed (ADO, A53-D, Kaleidoscope). Two channels (A53-D dual, ADO
  multichannel) were combined **by depth**, so planes can pass through each other.
- **Keyframes with a path type each.** ADO: Smooth (accelerates and decelerates, the smoothest curve through the
  keys), Linear (constant speed), Hold (jump and stay), Break (end the smooth curve here, no overshoot). Durations are
  whole frames. The app uses exactly these four.
- **Warps were options.** A53-D's warp option: page turns, circles, bursts, splits. Mirage: any shape (sphere,
  cylinder, explosion). NEC: tearing. Eclipse: curved wall, barrel. The app's warps: page turn, page roll
  (cylinder), sphere, circle (ring), burst, split, tear, curved wall/barrel, ripple.
- **Picture processing** (ADO IVP option, ALTA, Quantafex): mosaic (separate H and V block), posterise, solarise,
  luminance reversal (negative), blur (Y blur: lens out of focus), freeze, strobe, colourise, mirror.
- **Light and shadow:** ADO light source (shading by angle, shadow), A53-D drop shadow with its own opacity and
  shadow fly-by.
- **Trails** (decaying copies left behind a moving picture) appear in period showreels and late-80s DVEs; no period
  document read this session gives their numbers, so decay is a stand-in.
- **Vision mixer wipes:** pattern generators compare a shape ramp with the fader level; modifiers are border width,
  border colour (matte), softness, position (joystick), aspect, replicate, reverse and flip-flop; dissolve (mix),
  non-additive mix, cut. The A.C.E. Arena had 89 patterns; the SMPTE list has about 100.

## 3. Picture and timing (the engine's grid)

- Works on the TV Chain's **720 x 576 Rec. 601 grid**, R'G'B' 0-1, the 4:3 picture 702 samples wide from sample 9
  (the same grid as the EDIT tab and the chain's stage G). ADO picture units map onto it: X -4..4 across the 702
  samples, Y 3..-3 down the 576 lines.
- **Key** (alpha) at full bandwidth (A53-D 4:2:2:4). Colour is kept RGB inside the DVE; the chain's own 4:2:2 pass
  (stage G) is downstream, so a clean export stays clean (export contract).
- **Fields:** 50 a second. Interlaced exports render field 1 and field 2 at their own moments (half a frame apart)
  and weave them, so fast moves show period combing; or 50p, one frame per field.
- **Source interlace modes** (ADO): Frame (whole frame, best for graphics) and Field (one field, the missing lines
  made as the average of the two nearest lines, "slightly reduced vertical resolution").

## 4. Stand-ins (labelled in the app)

| What | Stand-in | Why |
|---|---|---|
| Resampling filter | mip-map with trilinear blend, bilinear within a level | ADO/A53-D filter details not read; this is an area-correct anti-aliasing filter of the same purpose |
| Smooth path maths | Catmull-Rom tangents through the keys, zero tangent at the first, last and Break keys (cubic Hermite in time) | gives ADO's described accelerate/decelerate and the Break behaviour; the exact curve maths is not in the pages read |
| Tension | extra control, 0 = off | not in the ADO pages read; offered for ease, labelled |
| Light source | shade = 1 - light x (1 - |cos angle to viewer|) | ADO describes a light source modifying intensity; formula not read |
| Trails | each past field re-drawn and faded by decay per field, up to 24 fields | numbers not in any source read |
| Warps (page turn, sphere, ripple ...) | geometric models: page turn = cylinder of radius r rolling along an axis; sphere = picture mapped to a ball; etc. | the period algorithms are proprietary; shapes match the period showreels and ad wording |
| Default durations | wipes and mixes 25 frames (1 s), DVE transitions 25-50 frames, spins 50-75 | ADO examples use 5 s; switcher defaults not read |
| Wipe shapes | SMPTE list as drawn by SMIL; modulation (wavy edge) and rotary angle as modifiers | SMPTE 258M not in the files |
| Mosaic block sizes, posterise levels | mosaic 2-64 samples each way; posterise 2-32 levels on Y and colour | ADO says user-set H and V block size, extent programmable; the ranges are stand-ins |

## 5. Not modelled (gaps)

- Real-time light sources on curved shapes (Mirage "Starlight") beyond the simple shading.
- Custom shapes written in Pascal (Mirage); the app offers the common canned shapes only.
- Key processors (Digi-Matte) and chroma keys: the DVE takes the picture's own alpha as its key.

## 6. Added 3 Dec 2026 (MolkeFKIC's stages 1-3 of the DVE study)

New picture state, all exact no-ops at their normal values, so every earlier output is unchanged (`npm run test:dve`
keeps its 38 original cases bit-identical; 17 new cases were added with `--add`).

| What | Spec row | Source | Stand-in |
|---|---|---|---|
| Mirror left-right / top-bottom | `D.mirror` | none read | the picture folded about its centre |
| Multi-image (1-8 copies across and down) | `D.tile` | none read | copies tiled inside the picture's own frame |
| Strobe (picture steps every N fields) | `D.strobe` | BM/E June 1986 (strobe effects named) | 2-25 fields; the state is held between steps, trails too |
| Colourise (keep Y, swap colour for a wash) | `D.colourise` | BM/E June 1986 (colourisation named) | method and the sepia default |
| Aimed light (from the side / from above) | `D.light_angle` | none read | at 0, 0 the original "facing the viewer" shading is used unchanged |
| Wipes that move (position, angle, aspect keyed) | `D.wipe_path` | SMPTE wipe list; mixers had joystick positioners | smoothstep between the wipe's keys |

Helpers that only write ordinary keyframes (`src/dve/helpers.ts`), so anything they make is something an operator
could have keyed by hand: ease helpers (overshoot, bounce, settle, gentle start and stop) and behaviours (keep
spinning, tumbling, drift, wobble, pulse, orbit).

The 92 new library effects (453 in all) are all built from the period controls: mirrors and multi-image, strobe moves,
colour washes and tints, light and shadow, wipes that move, and lower-third caption straps. None is copied from a
download; the gl-transitions pack (MIT) was read for ideas only. Anything clearly post-1995 will go in a separately
labelled "Modern extras" family (MolkeFKIC, 3 Dec), not mixed in with the period ones.

## 7. Added 3 Dec 2026 (stage 4): Modern extras, kept apart

MolkeFKIC (3 Dec): "keep it legal and keep it in line with our studio boundaries. If there are more modern effects, then
get them, but clearly state them in the folder." So everything here is labelled MODERN and lives in families named
"Modern extras: …" after every period family.

| What | Where from | Licence |
|---|---|---|
| 443 modern transitions | gl-transitions 3.5.0 (npm), the MIT shaders that need no extra picture | MIT, author per effect |
| 22 luma wipes | our own code (`src/dve/lumas.ts`) | ours |
| Your own luma pictures | opened or drawn by MolkeFKIC | the owner's |

Looked at and not bundled: KDE Store "Several Wipe Effects" (CC0, fine to open yourself), the Shotcut five-luma pack
(CC-BY 4.0: credit the author if used), other forum packs with no licence (don't use), Kdenlive's lumas (GPL, can't
ship in the app). The download sites were blocked from the build machine, which is why the built-in lumas are our own.

Spec row `D.luma_wipe` marks the luma wipe as a modern stand-in; its modifiers are the period ones (`D.wipe_modifiers`).
