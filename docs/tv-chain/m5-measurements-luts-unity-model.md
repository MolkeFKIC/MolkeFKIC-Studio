# TV Chain M5: measuring, LUTs and the Unity model (1 Dec 2026)

M5 is how the game's real-time look gets matched to the TV chain **by numbers**. All four parts are built.

| Part | Where | State |
|---|---|---|
| Look measurements (Unity Look Lab's numbers) | `src/chain/lookmetrics.ts`, **Measure** key | Done. Checked against an independent Python copy. |
| LUT export (.cube + URP lookup strip) | `src/chain/lut.ts`, `makeLut` in `media.ts`, **Make LUT** key | Done. Checked against flat fields. |
| Unity model (the game's shader maths on the processor) | `src/chain/unitymodel.ts`, **Unity model** box | Done. Filters and identities checked; **not yet checked against a real Unity frame** (needs one capture + its screenshot). |
| The fit (tune a Unity look until it lands on the chain) | `tools/fit-look.ts`, `npm run fit:look` | Done for 8b (section 4). |

## 1. Look measurements

The app measures a picture with exactly the numbers Unity's Look Lab > Measure Game View reports (black level,
brightness percentiles, Lab black / median / white, chroma by level, colour casts, sharpness at 576 lines), worked out
the same way: float32 maths (`Math.fround`), histogram percentiles, Unity's round-half-to-even, Lab D65 from sRGB, the
576-line area resize for sharpness. Definitions: `measurement-checks.md` (shared with the game project). ΔE2000 (section 2 of
that file) is new here: StudioCG implements it first, so its exact definition is now written down there.

**How it's checked.** `tools/lookmetrics_oracle.py` is a separate numpy float32 copy written straight from the document
and Unity's `LookLabMeasureWindow.cs`. It writes each test picture's 8-bit pixels and its numbers; `npm run test:measure --
OUT` measures the same pixels in the app's code and compares:

    python3 tools/lookmetrics_oracle.py OUT pictures...
    npm run test:measure -- OUT

On 12 pictures (the 9 reference JPEGs in project files, a PNG and two app screenshots) all 19 metrics agree: percentiles
exactly, everything else within 9.3e-6. `npm run test:chain` also checks hand-worked cases (half black / half white,
grey 119 = L 50.0, a flat picture's sharpness 0) and CIEDE2000 against Sharma, Wu and Dalal (2005) pairs 1 and 17.

**In the app.** *Measure* opens the table. Add the after picture (with its before-to-after ΔE), the before picture,
the Unity model (with its ΔE against the chain), and reference stills one by one or averaged (like Unity's
"Reference folder (averaged)"). With a reference in the table, numbers outside the tolerance show red. *Copy report*
gives Unity's text layout; *Save .json* writes look-file metric sets.

## 2. LUT export

A 3D LUT holds what a look does to colour and tone: for every colour going in, the colour coming out. The app makes
it **by measurement**, not by formula: every colour of the table is put through the whole chain as a flat patch, and
the middle of the patch is read back. So it carries the camera, tape, PAL, transmission, the set and the tube.

- **Input**: the before picture's colour, sRGB 0-1 (scene light up to the screen's white). **Output**: sRGB, what the
  TV shows. Light above scene white 1.0 (the knee and clip) isn't in a LUT; only the full chain has it.
- **Switched off while measuring, and listed in the file**: everything a LUT can't hold or that changes across the
  picture: overscan, lens character, gate weave and dirt, deflector specks and outages, VHS dropouts / tracking /
  jitter / head switch, and all noise (camera, grain, tape, snow). The tape and VHS stages got their own **Tape noise**
  switches for this.
- **Patch layout** (702 x 576 picture, 96 patches a render): 4 across, 24 bands of 24 lines. The lattice runs along a
  snake so a patch's neighbours are one step away (the chain's long reach, such as the VHS emphasis tail, then sees
  almost the same colour, as in a flat field). Each line starts with 200 samples (15 µs) of its first colour, so the
  streak after blanking lands outside the patch. The middle 8 lines are read (a whole PAL dot cycle, out of reach of
  the vertical filters), 40 samples in from each side, averaged in linear light (a saturated colour on a notch set
  comes out with a fine dot pattern; the LUT holds what it averages to).
- **Sizes**: 17 (quick, about 27 s in a browser), 32 (Unity URP), 33 (editing apps). 32 takes 342 renders.
- **Files**: `<name>_lut<n>.cube` (Resolve / Premiere / Photoshop; red fastest, DOMAIN 0-1, notes as # lines) and
  `<name>_urp<n>.png` (URP lookup strip: n*n wide, n high, blue picks the tile, red across, green up).
- **In Unity**: import the PNG with sRGB (Color Texture) off, Compression None, Generate Mip Maps off, Wrap Mode Clamp,
  Filter Bilinear, and put it in a Color Lookup override. The project's LUT size is 32, so use 32.

**Accuracy** (`npm run test:chain`, LUT 9 entries against flat fields of the same colour through the same chain): the
plain home TV look is exact (worst 0.03 of an 8-bit code). With home VHS on, neighbours 1/8 apart still reach each
other through the emphasis clip: worst 2.5 codes at size 9, and within 0.4 codes at 17 (steps half as big).

## 3. The Unity model

A copy, on the processor, of what the game's Broadcast look does, so the app can show (and measure) **what the game
will put on screen** next to **what the chain says it should look like**, from the same capture.

Ported from the game project `origin/main` ab4cd7d (1 Dec 2026): `Broadcast.shader` passes 1-16 (source camera / telecine,
resample, PAL encode, demodulate, separate, decode, output with the light tape layer, the Profile 8b scene-light
camera with auto-knee, PAL VHS record and playback), `BroadcastFeature.cs` (every uniform, the camera curve solver,
the per-frame hash) and `BroadcastFilters.cs` (the 5.5 MHz low-pass, the period notch, the VHS low-pass). Between
Unity's two stages sit URP's own post effects; the model does the LDR grading path: post exposure, Tonemapping (None
and Neutral), Color Lookup (open the PNG), contrast in LogC, colour filter, split toning, channel mixer, saturation.

**In the app.** *Open look file* (a `.look.json` exported from Unity). The Unity picture shows on the left of the wipe
(tag UNITY) with the TV chain on the right; it's framed and cropped exactly like the chain's own pictures, so the two
line up pixel for pixel. *Measure it* adds a column with its ΔE2000 against the chain. The box lists each stage it ran
and anything it left out. It is redone only when the picture, the look or the framing changes.

**What it leaves out**, and says so: it is a still (frame 0), so tube lag, field / film cadence, the auto-knee's
smoothing and VHS dropouts are out. URP Bloom, Film Grain, Chromatic Aberration, Vignette, Lift
Gamma Gain, Shadows Midtones Highlights, hue shift, non-flat Color Curves and ACES tonemapping are listed as "not in
the model" when a look uses them. Noise uses the shader's own hash, in double precision, so the grain pattern differs
but its strength is the same. Unity's textures are half floats; here they are 32-bit. URP grades through a 32-point
table; here the grading is worked directly. White balance uses the Planckian locus scaled so 6570 K is white
(BroadcastSettings says 6570 K is Unity's white); Unity's own `Mathf.CorrelatedColorTemperatureToRGB` is native code and
not published, so this is a **stand-in**.

**How it's checked so far** (`npm run test:chain`): the period notch is -20.00 dB at 4.43 MHz, the VHS low-pass half is
-1.50 dB at 3.38 MHz and the System I low-pass -3.00 dB at 5.5 MHz (the C# design targets); the camera curve solver
gives BT.709's 0.018 / 1.0993; a look with everything off returns the picture; a flat grey comes back unchanged through
clean Y/C, composite with comb, composite with the period notch, and PAL VHS (emphasis and de-emphasis are exact
inverses); URP Neutral maps 5.3 to white. **Still to do: check it against Unity itself.** MolkeFKIC: one Pub capture (Home key)
plus a Look Lab F12 screenshot of the same frame with Profile 8b on; the Unity model of that capture should measure the
same as the screenshot.

**Files and timings from the owner's PC.** Captures are in the game project's `TVChainCaptures` folder on the owner's linked PC (an
approved folder): stage them with the device folder tools rather than asking for an upload. Graphics card speed can only
be measured there (the cloud has no card); with MolkeFKIC's OK, run `npm run bench` through a Remote Control session in
the local dev folder. Changing the game's Broadcast files means porting the change here: `npm run verify -- --only=unity-model`
flags it.

## 4. The fit (`npm run fit:look`, first run 1 Dec 2026)

    npm run fit:look -- --captures DIR --look FILE.look.json [--lut LUT.png] [--path studio|home] [--ev 0.7]
                        [--out DIR] [--fit] [--scale 0.5] [--params a,b,...] [--no-tube] [--component]

`tools/fit-look.ts` renders each capture through the exact chain (the target) and through the Unity model with the look
file's settings, both framed to 768 x 576. With `--fit` it moves a few settings (default: cameraExposure, kneeSlope,
cameraSaturation, shadowSaturation, highlightSaturation, contrast, saturation, lutContribution) by coordinate descent
with step halving, at half size, until the mean CIEDE2000 stops falling. It writes `<name>_chain.png`,
`<name>_unity[_fitted].png`, `fit-report.txt` (every Look Lab number for both) and a NEW look file
`<name>_fitted.look.json` (signedOff false; never overwrites Profiles 8, 9 or 10). `--no-tube` compares with the decoded
signal (what a DVD holds); `--component` skips the PAL encode and decode (no dot pattern). `tools/png.ts` reads and
writes the PNGs (shared with `chain-test.ts`).

**First run (MolkeFKIC's 8 Pub captures, Profile 8b at camera exposure 0.7, Studio master, signal, component):** mean
ΔE2000 4.68 as it is, 2.16 fitted. Fitted: cameraExposure 0.325, kneeSlope 0.285, contrast 15, saturation -17.5,
Color Lookup contribution 0.19, small saturation trims. What still differs: the Unity model's picture is softer
(sharpness at 576 lines 0.115 against 0.171) and its neutral highlights lean slightly red. MolkeFKIC chose 0.7 over 2.7
(2.7 looked blown out to him) and the clean path, with the dot pattern kept as a switch (8b's Y/C separation dropdown).
Not yet checked: the Unity model against a real Unity frame of the same spot (needs a Home capture plus an F12).

**Sharpness (matched by the sharpness number, not by ΔE).** Pixel-by-pixel ΔE barely responds to edge detail or noise
(random noise and halos never line up pixel for pixel), so the fit can't find them. Measured on the captures: the chain's
extra crispness comes from its camera detail acting on the CCD noise in the shadows as well, while 8b's detail fades out
below about 15 % luma and was capped at 0.12. Hand-matched on the sharpness number and on shadow grain (std of luma minus
its 3 x 3 mean where the local mean is 3-20): detail 2 (the slider's maximum), width 2, limit 0.3, coring 0.01, camera
S/N 56 dB gives sharpness 0.177 against the chain's 0.171 and equal shadow grain; mean ΔE2000 2.37 (2.16 without, for
the reason above). Unity's edges show a little more halo than the chain's. The compositeDecode, better resample and Y/C
choices made almost no difference (8b doesn't run the composite decode). `fit:look` can now also move detailLimit.

Fixes found while fitting: URP White Balance is now modelled (LMS, Unity's ColorBalanceToLMSCoeffs), and the model
treats NaN as the graphics card does (saturate and max give 0), so bright saturated colours no longer turn black.
