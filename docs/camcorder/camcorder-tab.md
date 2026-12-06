# CAMCORDER tab (2 Dec 2026)

MolkeFKIC asked for a tab that makes home video from 1985-1995 consumer camcorders: a drop-down of camcorder types, a date
and time you can set, a clock that can run in real time, and **every indicator a camcorder might show** available to
turn on and off, move and scale on its own.

**Rule kept:** the tab only *reads* the TV Chain (its research table and its stage functions). Nothing in
`src/chain/` or `docs/tv-chain-spec.json` changed, and `npm run test:golden` stays bit-identical. The camcorder has
its own golden check, `npm run test:camcorder` (`tools/camcorder-golden.ts`, `docs/camcorder/golden.json`), and its
own numbers file, `docs/camcorder-spec.json` (checked by `npm run check:spec`).

## The picture path

| Step | What happens | From |
|---|---|---|
| Framing | Zoom (optical, then digital), stabiliser crop, handheld shake (moves and a slight turn) | `autos.ts`, CAM.shake |
| Light | Scene light in lux and its colour (K); auto exposure closes the iris, then raises the gain in low light (noise up); white balance auto / indoor / outdoor / hold | TV Chain stage A maths, CAM.ae, CAM.awb, CAM.agc_max, CAM.full_video_factor |
| Focus | Auto focus hunts at REC, on big picture changes and at times you set (longer for through-the-lens AF and in low light); or manual blur | CAM.af_hunt |
| Lens | TV Chain stage B (vignetting, lateral colour, corner softness) at the type's amount | stage B |
| Pickup | One tube with a stripe filter, one CCD with a complementary colour mosaic (colour at half resolution, false colour on fine detail, colour shared down pairs of lines), or three CCDs; TV Chain stage C smear, field integration, tube gamma and noise at the type's S/N and the AGC gain; a tube's lag and comet tails on clip exports | stage C, CAM.single_chip, CAM.tube_camera |
| Processing | TV Chain stage D with consumer sharpening, then the digital zoom (sample and hold), the fader | stage D |
| Burnt-in display | Indicators set to "Burnt in" (date, time, titler by default) keyed into the signal before the tape | `osd.ts`, CAM.osd_dot |
| Tape | The TV Chain's colour-under recorder (stage N) with the format's luma bandwidth and S/N, LP losses, tracking, dropouts, timebase wobble; or DV's 4:2:0 and 8 x 8 DCT; copies onto home VHS | CAM.luma_bandwidth, CAM.luma_snr, CAM.lp_penalty, CAM.dv |
| TV | The camcorder's PAL encoder (stage H), the home set's decoder and tube (L, M); or the viewfinder (black-and-white tube or colour LCD, live camera, every indicator); or the signal | stages H, L, M, CAM.evf |

## Camcorder types (generic, no makers' names)

1985 shoulder VHS with one tube · 1986 first 8 mm · 1987 VHS-C compact · 1989 Hi8 enthusiast · 1990 S-VHS-C ·
1992 VHS-C palmcorder with stabiliser · 1993 8 mm with colour LCD · 1995 Hi8 palmcorder · 1995 early digital (DV,
three CCDs). Sourced anchor points: the 1984 single-tube camera (Panasonic PK-958 service manual: 300 lines, 45 dB,
7 lux, 8:1 zoom, its viewfinder indicators and titler), the 1989 8 mm camcorder (Canon A1 museum sheet: 1/2 inch CCD,
420,000 pixels, 10x zoom, 25 lux, 0.7 inch viewfinder), the format carriers (Sencore TT189, Sony CCD-VX3 manual),
DV (Adam Wilt's DV summary). The types in between are stand-ins between those points, listed on each type.

**The popular handhelds (3 Dec, MolkeFKIC: "just the typical and most popular old school handheld camcorders").** Five
more types, one per camcorder most families actually owned, still without makers' names: 1984 first VHS-C (1/2 inch
tube), 1987 full-size VHS shoulder camcorder (CCD), 1988 budget VHS-C, 1989 passport-size 8 mm, and 1991 VHS-C
palmcorder (1/3 inch CCD, row `CAM.palm_1991`, sourced from that year's model sheets; the others sit between the
sourced points like the rest). When MolkeFKIC's manuals arrive, their numbers replace the stand-ins.

**Play** (under the picture, or Space): renders every frame of the shot once (you see them arrive), then plays it at
25 frames a second on a loop, with the camcorder's sound for a still picture. Changing any setting stops it.

## The camcorder's sound (3 Dec)

Exported videos get the sound **as the camcorder recorded it** (`src/camcorder/sound.ts`, box "Camcorder sound"):
the built-in mike (mono on the family VHS-C and first 8 mm types, stereo on hi-fi, Hi8 and DV; CAM.mic), what it
picks up on the body (tape transport hum, the zoom motor's whine while zooming: CAM.motor_noise; handling bumps that
follow the hand shake, and wind with a wind-cut switch: CAM.handling), overload on sudden loud sounds, then the
**automatic level control** that every home camcorder had (slow to react, it turns pauses and the hiss right up:
CAM.alc). Then the format's own track (CAM.sound_track) through the AUDIO tab's models, read only: VHS / VHS-C linear
(SP or LP), S-VHS-C hi-fi, 8 mm AFM (the hi-fi model stands in: no PAL AFM figures found), DV clean. Copies onto VHS
and the TV view's loudspeaker follow, as for the picture. A still gets the camcorder's own noises. The sound is also
saved beside the video as `<name>_camcorder-sound.wav`. Sources: Videomaker 1995 (two articles), Wikipedia 8 mm;
levels and times are stand-ins, labelled.

## The on-screen display (25 indicators)

REC / standby, tape counter, tape remaining, battery, SP / LP, zoom bar (optical and digital part), date, time,
titler (3 lines), fader, programme AE, white balance, AF / MF, stabiliser, sound mode, warnings (LOW LIGHT follows
the gain), self timer, shutter speed, gain up, backlight, digital effect, index mark, format badge, centre marker,
safe-area corners. Each has: on / off, where it goes (**Burnt in** = recorded, **On output** = the camcorder's
DISPLAY button on its video out, **Viewfinder** = only in the viewfinder view), across, down, size, colour, text
(with the period choices), blink. Drag on the picture to move, drag the yellow corner or scroll to scale, arrow
keys nudge (Shift for bigger steps). The character ROM is 5 x 7 dot capitals with a black border or drop shadow.

The clock: set the date and the time REC was pressed (or **Now**), **Clock runs** ticks it with the clip (it rolls
over midnight and the year), 5 date styles, 12 / 24 hour, seconds.


**Layers, handles and History (3 Dec):** the indicators are listed as layers with the shared Layers list (tick to show, lock so a drag can't move it, click to choose), dragged and sized with the shared transform handles (move, and the four corners keep the shape: a character generator only places and sizes its text) and every change goes in the shared History (Ctrl+Z / Ctrl+Y), the same parts as PAINT, EDIT and CAPTION (`src/ui/layerlist.ts`, `transform.ts`, `history.ts`, used as they are). The lock and the history are app comforts only: never saved, never in an export.

## Exports

- **Save picture** (PNG), **Save / Load settings** (`.camcorder.json`).
- **Export video** (desktop app, FFmpeg): MP4 / MOV / MKV, 4 sizes, 25i / 50p / 25p, sound kept; a still runs as a
  clip of the length you set (so the clock ticks and the camera moves). A Run Log is saved beside it.
- **Export for YouTube**: MP4 1440 x 1080, 50p, AAC. **Export for Unity**: MP4 768 x 576, 25p (Video Player).
- **Display for Unity** (3 Dec): the display as a layout file (`.camcorder-osd.json`) that the game's
  `CamcorderDisplay` draws live (the clock runs, REC blinks, the counter counts). See `docs/contracts/camcorder-osd-layout-contract.md`.
- **Display alone**: the indicators alone as a see-through video (MOV ProRes 4444 with alpha, any length) for any
  editor, in the desktop app. In the browser it saves a .zip of see-through PNGs (up to 60 seconds) instead.
- **Add to edit**: renders the clip (or uses the last export) and puts it in the EDIT tab's bin. It is already
  through the camcorder and the TV, so set its look to off in the edit.

## Playing the tape back (3 Dec)

The **Playing the tape back** box decides how **Export tape** watches the tape (one shot on the tape is fine):

- **VCR playback**: blank tape **snow** before the recording, the moment of **black after PLAY** while the VCR's
  servos settle (CAM.play_squelch, Beeching 1985 p.26), then the recording with the **moments** you add:
  - **Pause**: one field shown twice; a **2-head** VCR shows one noise bar (move it with *Pause bar place*, as the
    tracking control did), a **4-head** one a clean still (CAM.play_still).
  - **Search forward / back**: the tape runs at 2-9 x; noise bars where the heads cross tracks, speed - 1 of them
    forward and speed + 1 back, drifting; about half the picture noisy on a 2-head machine (CAM.play_search).
  - Sound is muted in pause and search (the linear head can't read at the wrong speed); blank tape gives a quiet
    hiss (stand-in level).
  - After the recording: **snow**, the VCR's **blue screen** (later VCRs, from about 1988, stand-in) or black.
  - The bars and snow are black-and-white: with no burst under the heads the VCR's colour killer shuts its chroma off.
- **Loop**: starts and ends on snow so the video loops without a seam (a found tape on a TV in the game).
- **Watched on**: *Home TV, straight off the VCR*, or a **clip show**: the tape's playback goes into a TV Chain look
  (the samples and your saved looks) as a source after the camera stages, so it goes through the studio, PAL,
  transmission and the viewer's set like any other source. Needs the Home TV view.

Engine: `src/camcorder/playback.ts` (pure, seeded); `renderCam(..., trick)` adds it only when asked, so plain play
is bit-identical (the goldens). `npm run test:camcorder` checks the timeline, the bar counts, a clean 4-head pause,
black-and-white snow, the blue screen and the clip-show route.

## Stand-ins and open points for MolkeFKIC

- Every stand-in is labelled in the spec, in the tab's last box and in each Run Log.
- The playback wobble on vertical edges comes from the TV Chain's home VHS model (100 ns timebase jitter, the same
  as Profile 10b). It shows strongly on fine stripes; the tab has a **Timebase wobble** slider (1 = the research
  figure) if you want less. The TV Chain itself is unchanged.
- Bright white burnt-in text leaves a dark streak to its right on analogue formats: that is the VHS model's FM clip
  after pre-emphasis (also unchanged). A slightly grey text colour reduces it, as real character generators did.
- No period sheet gives camcorder auto-focus, auto-exposure or white-balance speeds: these are stand-ins read from
  how home video behaves. Period manuals MolkeFKIC can supply (any camcorder 1985-95) would replace them.
- PAL Video8's colour-under carrier (732 kHz) is not in the sources (743 kHz is the NTSC figure); it doesn't change
  the picture model, which works on the colour bandwidth.
