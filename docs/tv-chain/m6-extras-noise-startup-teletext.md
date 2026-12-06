# TV Chain M6: the extras

MolkeFKIC's rule (2 Dec 2026): **the research data, maths and outputs must not change.** So every extra here is
additive and **off by default**:

- Extras read the research table (`docs/tv-chain-spec.json`) but never write it. Their own numbers live in
  `docs/tv-chain-extras-spec.json`, each with its source and confidence, stand-ins labelled
  (`npm run check:spec` checks that file too, and that it never redefines a research row).
- `npm run test:golden` renders the research looks and fails if a single one moves. `npm run verify` runs it.
- `npm run test:extras` checks each extra against its spec rows, and that it does nothing when off.

Sources follow MolkeFKIC's order: period documents first (the DTI 1984/1990 System I specification in the project
files is the main one here), then Claude's research, then Google notes as leads only.

In the app, every extra is in the **EXTRAS** box at the bottom of the TV CHAIN tab's right-hand column.

## 1. Noise plates for Unity

**What:** the current look's noise on its own, as a numbered sequence the game can lay over its picture.

**How it's made:** a flat grey goes through the look twice: once as it is, once with every noise source off
(camera noise, film grain, tape noise, reception snow, deflector specks, VHS noise, dropouts and tracking). The
plate is the difference, in the screen's sRGB values. The clean picture is taken at the same place in PAL's
4-frame (8-field) sequence as the noisy one, so the subcarrier's own pattern cancels and only noise is left.
Gate weave is held still in both (a flat grey can't show it).

**Three greys** (`X.noise_plate_levels`, a tool setting): shadow 0.02, mid 0.18, highlight 0.6 of a white card.
The chain's noise changes with brightness (gamma, knee, coring), so the game can pick the plate by the pixel's
brightness.

**Files** (in a folder you pick): `noiseplate_<time>_<grey>_000000.png` (16-bit, value = noise + 0.5) and/or
`.exr` (signed noise, no offset), plus `noiseplate_<time>_plates.json` with the look, the settings, the size,
the rate, and for each grey its measured sigma, mean and clean screen level.

**Rate:** 25 frames a second (each frame holds both fields) or 50 (each field on its own, line-doubled).

**Using them in Unity:** screen = screen + (plate - 0.5), stepping one plate frame per 1/25 s (or 1/50 s) and
looping. The `howToUse` line in plates.json says the same. The game's own Broadcast feature already makes noise;
the plates are for places it doesn't run (UI overlays, video textures) or to check its noise against the chain's.

**Checked:** (test:extras) the clean render repeats exactly with PAL's 4-frame sequence; every plate has noise;
it averages to zero (within half an 8-bit step: noise through the tube's gamma shifts the mean a little, which is
real); every frame is a new pattern. Studio master mid-grey noise is about 0.3 of an 8-bit step, home TV about
3.4 (snow).

## 2. Start-up and closedown builder

**What:** a list of items played one after another and exported as one video with its sound: **black**,
**colour bars** (75 % or 100 %), **the test card**, **the station clock**, each optionally with a **caption page**
from the CAPTION tab keyed on top, and with or without **line-up tone**.

**How it's made:** every picture is made by a signal generator on the Rec. 601 grid and enters the chain after
the camera, as the station's own generators did. Then it runs through the current look (studio master or home TV,
with everything you've set), frame by frame on every core.

- **Tone** (`X.lineup_tone`): 1 kHz. The period analogue line-up level (0 dBu, PPM 4) is written into the file at
  the digital alignment level, -18 dBFS (EBU R68). Labelled a stand-in until an Irish period document gives the level.
- **Clock** (`X.station_clock`): our own design (no real station's clock), round on a 4:3 screen, blue, black or
  grey face, a yellow second hand that sweeps or ticks, set to any start time (e.g. 17:59:30 to run up to six).
  The second field is drawn 20 ms later, so the second hand moves like a camera shot of a real clock.
- **Captions:** load the PNG, several PNGs, or the .zip from Export anim. They're keyed with the same keyer as the
  next extra.

**Files:** the video, `<name>_sound.wav` (the tone track on its own, also useful in Unity) and `<name>_runlog.json`
(the look's Run Log plus the sequence, the captions used and the tone's source). The list itself saves as
`<name>.tvseq.json` (Save list / Open list). The ▶ on each item shows it in the viewer through the current look.

**Checked:** the sound is exactly as long as the pictures; the tone is 1 kHz at -18.00 dBFS; black is silent; the
clock's hands are where they should be at 18:00; items start on the right frame; clock frames are repeatable.

## 3. Captions keyed in at stage G

**What:** a page or animation from the CAPTION tab laid over any picture, video or capture, the way the caption
generator fed the vision mixer's keyer. (Making and styling captions stays in the CAPTION tab.)

**How** (`X.caption_key`, `X.caption_geometry`): the caption's colours are already video (R'G'B'), so they are the
fill; its see-through parts are the key. out = picture x (1 - key) + fill x key, on the 720 x 576 Rec. 601 grid,
**before** the studio's 4:2:2 pass, so the caption then goes through PAL, tape, transmission and the set like
everything else. The 4:3 page (1536 x 1152, or the 1486 x 576 native page, or 720 x 576) fills the 52 µs picture
(702 samples) and 576 lines; each sample is the area average of the page pixels under it, with the fill weighted by
the key so see-through edges don't go dark.

**Controls (EXTRAS > Caption key):** load a PNG, several PNGs or the .zip from Export anim; Key on; key level (a
fade on the mixer); the frame where it comes in (videos and captures); loop or hold an animation. 50 fps caption
sequences put one picture in each field; other rates pick the nearest picture in time.

**Engine:** one optional step (`RenderOptions.x.key`), used only when a caption is keyed. The Run Log's stages
name it. Exports and the start-up builder use the same keyer.

**Checked:** the page fills exactly samples 9 to 710; 2 page pixels make one line; the fill replaces the picture
where keyed and leaves the rest untouched to the last bit.

## 4. Teletext pages

**What:** write a teletext page and see it as the set's own decoder showed it, including what bad reception did to
it. Our own pages only (the sample is a made-up "STUDIO TEXT" index; no real service's page is copied, and the app
never says Ceefax, Oracle or Aertel).

**The decoder** (`X.teletext_page`, `X.teletext_character`, `X.teletext_display_path`): 40 x 25 cells, row 0 the
header (the set's own "P100", your service name, a running clock). Level-1 control codes with their set-at /
set-after rules: 7 text colours, 7 mosaic colours, new / black background, double height, flash, conceal (REVEAL),
contiguous / separated graphics, hold / release graphics, boxes. Letters are the 5 x 9 dot matrix in a 6 x 10 cell
(sampled from the CC0 Bedstead font, see docs/project/licences-and-sources.md), with the chip's character rounding (half-dot diagonal fill
on the in-between lines). Mosaics are 2 x 3 blocks 3, 4 and 3 dots high. The decoder drives the tube's R, G and B
directly, so text is sharp and pure, with no PAL decode, laid in after stage L.

**Where on the screen** (`X.teletext_geometry`, partly a stand-in): 40 characters x 6 dots at 6 MHz = 40 µs of the
52 µs line (540 samples), and 25 rows x 20 lines = 500 lines, both centred (sets varied).

**Modes:** Text (the page on its own; the set blanks the picture), Mix (letters over the picture), Box (only boxed
parts: subtitles and newsflashes).

**Reception** (`X.teletext_vbi_lines`, `X.teletext_bit_rate`, `X.teletext_data_amplitude`,
`X.teletext_decoding_margin`, all from the 1984/1990 DTI System I specification; error model `X.teletext_errors` a
stand-in): the data is 6.9375 Mbit/s NRZ at 462 mV on lines 7-22 and 320-335. The eye left at the transmitter is the
DTI table's decoding margin (65 % main transmitter, 54 % transposer, used for the deflector), closed further by the
strongest ghost; the noise is stage K's snow. Bit error rate = Q(half eye / noise). Each character carries odd
parity: a failed character keeps the last good one (a space if none), a double error can slip through as a wrong
character. "Times received" models the page coming round again in the cycle. Studio master: no errors. Home TV at
44 dB: no errors to speak of. The rural deflector: about one bit in 7 wrong, so pages are badly broken. Played back
off a home VHS recording: no teletext at all (3 MHz of tape can't carry 6.9 Mbit/s).

**Editing:** the page editor takes one line a row, with control codes in braces ({red}, {gyellow}, {newbg},
{double}, {flash}, {conceal}, {sep}, {7f} for any byte...). The UK set's symbols (£ ½ ¼ ¾ ÷ ← → ↑ #) can be
typed. Open and Save .tti (the plain page format teletext editors use). Show page puts it on a black picture.

**Checked:** markup and .tti round trips; the sample fits 40 cells; studio / off air / deflector / VHS error rates;
more receptions mend more characters; the page is 540 samples wide and centred; text mode blanks the rest.

## 5. Batch and watch folder

**What it does:** EXTRAS > Batch runs every picture (PNG, JPEG, EXR), video and Unity capture folder in one folder
through one look, into a second folder. Each file is rendered exactly as the TV CHAIN tab renders it (the same
engine, the same settings, nothing added), so the look can't drift between files. Outputs: `<name>_tvchain.png`
for pictures, `<name>_tvchain.<mp4|mov|mkv>` for videos and captures, a `<name>_tvchain_runlog.json` beside each, and
one `batch_<time>.json` listing the whole run.

**Watch folder:** what's already in the folder is left alone; every 10 seconds the folder is looked at again, and a
new file runs once its size, date and (for a capture folder) frame count have stayed the same across two looks, so a
file still being copied or a capture still being written isn't read half-done.

**Choices:** the look (the tab's current one, a saved look or a sample), video format, size, motion, sound, and
whether to also key in the caption and teletext page switched on in EXTRAS. The input and output must be different
folders. Videos use the first rate choice the tab would offer (24 fps runs at 25, 30/60 are converted).

**Checked:** file kinds are recognised; the watcher holds back a growing file and runs it once steady, and never
repeats a file; in the desktop app a folder with a PNG and a 1 s video with sound gave a 768 x 576 PNG and a 25 fps
768 x 576 MP4 with its sound, each with a Run Log.

## 6. Spec table editor (your own copy)

**What it does:** EXTRAS > Spec table lists every number in the research table (`docs/tv-chain-spec.json`) with its
confidence, stand-in flag and sources, and lets you type your own. Search by id, word or unit, or pick a stage;
"Only my changes" shows just what you've changed. Each number has Reset; Reset all clears every edit. Save edits /
Open edits keep them as a small .json file (also handy to send to Claude).

**How the research is protected:**
- The shipped table is never written. Your edits are kept separately (in the app's own storage) and applied to a
  copy.
- The copy is only used while **Use my edited table** is on, and that switch is **off every time the app starts**.
  With it off, the engine is given the shipped table itself, not a copy.
- While it is on, the EXTRAS box says so in colour, the Run Log's spec version reads "0.1.0 + your edits (n)", its
  `specEdits` lists every changed number (research value and yours), and its stand-in list starts with a line
  naming them.
- Built filters are thrown away whenever the table changes, so nothing made from your numbers can linger after
  you switch back.
- Numbers outside the research range are allowed but marked.

**Checked:** with the switch off (or no edits) the engine gets the shipped table object; an edit reaches the engine
and the Run Log lists it; switching back gives the research picture bit for bit; the shipped table is unchanged;
save/open round trip; `npm run test:golden` unchanged.

## 7. Standards conversion 525/60 -> 625/50

**What it does:** a 29.97 or 59.94 fps video (an American programme) gets two more Frame rate choices beside the
existing "blended" one, which is unchanged and still the first choice:
- **converter, 2 fields x 2 lines (smooth):** each 50 Hz output field is made from the two nearest 59.94 Hz source
  fields, weighted by time, and each output line from the two nearest source lines (`X.converter_aperture`, linear).
- **converter, drop and repeat (judder):** each output field is the nearest source field, so about 10 source fields a
  second are skipped: the jerky motion of the crudest converters (`X.converter_aperture`, nearest).

Both treat the source as a 525-line System M picture first (`X.system_m`, from BT.470): 485 active lines (so the
converter really does stretch 485 lines to 576) and luma limited to 4.2 MHz (a -3 dB Gaussian stand-in for the
transmitter's limit). Interlaced files are split into their 59.94 fields first. The conversion works on the video
signal (gamma-encoded codes), as the converters did. The sound is kept at its own speed.

**Stand-ins and limits:** the research table (`G.standards_conversion_imports`) says imports were field-blended with
unknown apertures; linear 2 x 2 is the simplest blending converter. Motion-compensated converters (about 1988 on)
are not modelled. NTSC's own colour (narrow I/Q bandwidths) isn't added.

**Checked:** System M numbers come from the extras table; nearest skips 10 fields a second and never mixes; linear
always uses the two nearest fields with time weights; 485 -> 576 lines; the 4.2 MHz limit softens fine detail but
leaves flat areas and colour difference alone. In the desktop app a 59.94p ramp and a 29.97 interlaced test video
both gave 50 fields of 576 lines (the ramp showing the skips with drop and repeat, and an even ramp with 2 x 2), and a
10-frame export went through the renderer.

## 8. PALplus (widescreen PAL, from 1994)

**What it does:** EXTRAS > PALplus sends a 16:9 picture the PALplus way and shows it as an ordinary 4:3 set did: the
picture letterboxed in 432 lines (`X.palplus_letterbox`; switching on sets Framing to Letterbox), and the "vertical
helper" in the 144 lines of black bars, 72 above and 72 below. The helper is the vertical detail the 432-line squeeze
lost, near black, on the colour subcarrier's U axis (`X.palplus_helper`), so on a 4:3 set it shows as a faint
moving blue-yellow pattern in the bars wherever the picture has fine vertical detail, and nothing where it is flat.
It is added at the PALplus encoder: after the studio's 4:2:2 pass, before the PAL encoder (so it goes through
transmission, reception, VHS and the set's decoder like the rest of the signal). Off at every start. The Run Log
names it and flags it as out of era before 1994 (`X.palplus_years`).

**Stand-ins:** the helper's level (300 mV peak, on 700 mV white) and its filter (one helper line per 3 picture lines:
the middle line minus the mean of its neighbours) are not in the project's sources (ETS 300 731 would settle both).
A PALplus widescreen set rebuilt the full-height 16:9 picture from the letterbox and the helper; that needs a 16:9
output size the app doesn't have yet, so only the 4:3 set is shown.

**Checked:** 432 / 72 / 144 lines; a picture with vertical detail puts colour in the bars (0.005 -> 0.235 B'-R'), a
flat one leaves them black; the letterboxed picture itself is unchanged; full helper = 300 mV peak; the Run Log lists
it; `npm run test:golden` unchanged.

## 9. The sound carrier on the picture

**What it does:** EXTRAS > Sound carrier adds System I's FM sound carrier, 5.9996 MHz above the vision carrier
(`X.sound_carrier`), and optionally NICAM at 6.552 MHz (`X.nicam_carrier`), to the composite signal after reception
and before the set (or the home recorder's tuner). What the set's sound trap lets through beats into the picture as a
fine pattern: still on silence, swaying with a 400 Hz line-up tone at 42.7 kHz deviation (`X.sound_fm`, DTI).
Off air only (the home path with reception on); runs on the processor. Off at every start.

**Level:** the sync-tip carrier is (white - sync tip) / 0.8 in composite units (negative modulation, white at 20 %
carrier: `J.modulation`); the sound carrier is that / sqrt(vision:sound power ratio) (`X.vision_sound_ratio`:
Ireland 10, UK 5, BT.470 table 20; the default is Ireland); then the set's trap (`X.sound_trap`: good 40 dB,
average 32 dB, poor 24 dB, a stand-in). That gives about 10 mV for Ireland with an average set and 25 mV with a poor
one. NICAM is 100:1 below the vision carrier, drawn as noise 364 kHz either side of its carrier (stand-in spectrum).

**Checked:** the levels follow the formula; a poor trap changes a grey picture about 6 times more than a good one;
the studio path is untouched; the Run Log names it; `npm run test:golden` unchanged.
