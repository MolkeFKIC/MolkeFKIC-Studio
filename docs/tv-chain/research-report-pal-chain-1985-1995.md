# Tracing the PAL picture chain from lens to living room

The 1985-95 UK/Irish picture chain can be rebuilt stage by stage with numbers taken straight from the standards for the middle of the chain: **PAL System I encoding (Y' = 0.299R' + 0.587G' + 0.114B', U = 0.493(B'-Y'), V = 0.877(R'-Y'), subcarrier 4 433 618.75 Hz, chroma filtered to 3 dB at 1.3 MHz, 5.5 MHz video, V switched line by line)**, Rec. 601 4:2:2 digital (13.5/6.75 MHz, Y 16-235), the RF channel, and the PAL-D delay-line receiver ([BT.470-6][bt470]; [BT.601-5][bt601]; [TDA4661][tda4661]). The two ends of the chain are much less certain. Camera factory settings (knee, clip, detail), telecine machine specs, consumer CRT gamma and overscan, the per-dub loss of each tape generation, and the rural reception impairment grades were **not found in any period primary source**, so the engine needs labelled stand-ins there. The best hard data for those ends is the 1985 Philips Plumbicon lag tables, the Sony 1993 CCD camera catalogue, and the 1986 Philips colour-tube data book ([Philips T10][t10]; [Sony 1993][sony1993]; [Philips T08][t08]). Several of the game's existing Unity "Broadcast" settings check out against the sources: the **922 samples per line equals 4 × fsc over the 52 µs active line**, the 1.3 MHz chroma low-pass is the BT.470 figure, and the 40 ns chroma delay sits inside BT.470's 50 ns tolerance. The **0.4 knee slope compresses far less highlight than the only sourced BBC practice** (about 1.5 stops of headroom). For the Father Ted look specifically, the sources confirm multi-camera recording at The London Studios, the studio's Hitachi SK-F710 cameras (1989-91 to 1997) and Clare locations. They do **not** confirm the tape format, whether the cameras used tubes or CCDs, or whether the location scenes were shot on film or video ([Wikipedia: Father Ted][wiki-ft]; [tvstudiohistory: London Studios][tsh-lwt]).

---

## 1. Plain-English summary for MolkeFKIC

Think of a 1990s TV picture as a photograph that went through about a dozen machines before it reached a sitting room. Each machine did something you can name and measure. The app you want to build runs the game's footage through the same machines in the same order, with each machine's settings taken from a manual or standard wherever one exists. Your photographer's instincts carry straight over. The camera stage is exposure, white balance and a highlight roll-off curve. The tape and transmission stages are like re-scanning a print: every pass adds grain and loses fine detail. The TV set is a final print on a particular paper, viewed from across the room.

A few words recur throughout. **Luma** (Y') is the black-and-white part of the picture and **chroma** is the colour part. PAL sends the colour on a fine wave called the **subcarrier** (4.43 MHz) riding on top of the black-and-white picture. TVs then have to pull the two apart, and that separation leaves rainbow shimmer on fine stripes ("cross-colour") and crawling dots on colour edges ("dot crawl"). **Gamma** is the tone curve, like a Lightroom tone curve the camera always applied. **Knee** is a gentle shoulder that squeezes highlights so a bright window does not blow out instantly, and **clip** is the hard ceiling above it. **MHz** here means horizontal sharpness: 5.5 MHz is broadcast sharpness, about 3 MHz is VHS sharpness. **TVL** (TV lines) is another way of saying the same thing, and the formula in section 3 converts between them. **dB S/N** is how far the noise sits below the picture: every 6 dB less means about twice as much visible grain. A **generation** is one copy of a tape. A **field** is half of a TV frame: every other line, drawn 50 times a second. That is why video motion looks smooth and "live", while film shown on TV at 25 frames per second looks different.

The research is strongest in the middle of the chain, the PAL coding and the transmitter, where the official ITU and EBU documents give exact numbers. It is weaker at both ends. Factory settings for 1980s cameras sit in maintenance manuals nobody has put online. Nobody has published how much a 1990 Irish sitting-room TV overscanned (cropped the picture edges), or what its true gamma was. Where a number is missing, the report says so, gives a labelled stand-in, and lists the document that would settle it (section 9). Two quick wins are open to you as a photographer. You could photograph a real CRT television through a macro lens to measure its mask pitch and phosphor colours. You could also capture frames from old off-air VHS tapes or DVDs to use as reference frames the app measures itself against.

One practical point changes how you export from Unity. Real cameras saw highlights up to about 600% of "normal white" and squeezed them with the knee ([Roberts 2006][roberts2006]). An ordinary 8-bit PNG stops at 100%. To get authentic knee, blooming and comet-tail behaviour, export **linear high-dynamic-range frames (EXR) at 50 frames per second** for "video" looks and at 25 frames per second for "film" looks. Section 3 explains why.

---

## 2. The chain diagram

```
 SCENE (game render, linear HDR)            FILM ORIGINATION PATH
   |                                          |
 [A] Lighting & exposure                    [E] Film stock (16mm neg, 25 fps)
   |                                          |
 [B] Lens / optics                          [F] Telecine (flying-spot or CCD line array)
   |                                          |   log -> masking -> gamma 0.4 -> grade -> lift
 [C] Pickup: 3-tube Plumbicon OR 3-CCD        |
   |                                          |
 [D] Camera processing                        |
   |   matrix -> gamma/toe -> knee -> clip    |
   |   -> detail -> noise                     |
   +------------------+-----------------------+
                      |
 [G] Studio processing: 4:2:2 8-bit islands (DVE, CG, stores) and/or N10 analogue component
                      |
 [H] PAL composite encode (house distribution)
                      |
 [I] Videotape: acquisition, edit master, TX dub (N generations)
                      |
 [J] Transmitter: PAL-I encode, group-delay pre-correction, VSB negative AM, 8 MHz channel
                      |
 [K] RF path: VHF/UHF, noise (snow), echoes (ghosts), impulse interference, deflector hops
                      |
 [L] Receiver: IF SAW, Y/C notch, PAL-D delay-line decode, peaking, matrix
                      |                 \
 [M] CRT display & viewing               [N] Home VCR (VHS SP/LP): record off-air -> play back
                                                 -> back into [L] and [M]
```

| Stage | Studio video (e.g. sitcom studio) | Film origination (location insert) | Off-air home viewing | Home VHS (off-air recording played back) |
|---|---|---|---|---|
| A Lighting & exposure | yes | yes (film exposure) | inherited | inherited |
| B Lens | yes | yes (film lens; data not found) | inherited | inherited |
| C Pickup (tube/CCD) | yes | no (film replaces it) | inherited | inherited |
| D Camera processing | yes | no | inherited | inherited |
| E Film stock | no | yes | inherited | inherited |
| F Telecine | no | yes | inherited | inherited |
| G Studio 4:2:2 / component | yes (graphics, DVE) | yes (URSA 4:2:2 from 1989) | inherited | inherited |
| H PAL composite house encode | yes (period default) | yes | inherited | inherited |
| I Tape generations | yes (2-4) | yes (transfer + edit) | inherited | inherited |
| J Transmitter | for broadcast output | for broadcast output | yes | yes |
| K RF path | no (studio monitor view) | no | yes | yes |
| L Receiver decode | no (Grade 1 monitor instead) | no | yes | yes (twice if VCR fed by RF) |
| M CRT | studio monitor preset | studio monitor preset | home set preset | home set preset |
| N Home VCR | no | no | no | yes |

---

## 3. Engine calculation tables

**How to read these tables.** "Source (URL)" links resolve to the full URLs in section 10. Confidence is **H** (primary standard or datasheet read directly), **M** (secondary source, a primary source outside 1985-95, or a code constant quoting a spec), or **L** (inference). Any row marked **Stand-in: yes** has no period source and must be written into `docs/hardware-spec.md` as a stand-in, with the stated reason. **[DERIVED]** means computed here from cited inputs, with the working shown. **[NTSC]** means the value comes from NTSC practice or NTSC-tuned code. **[OUT]** means the source is dated outside 1985-95 and is used only to bracket a value.

**Global engine conventions (recommended).** Component and digital stages run on the Rec. 601 grid (13.5 MHz, 720 samples, of which 702 form the 4:3 picture). Composite PAL, tape and RF stages run at 4 fsc = 17.734475 MHz, which is 1135.0064 samples per 64 µs line and **922.19 samples per 52 µs active line** [DERIVED from [BT.470-6][bt470]: 4 × 4 433 618.75 Hz × 52 µs]. Video-originated material is processed as 50 fields/s, each field taking alternate lines of a 50 fps render. Film-originated material is processed at 25 fps, with each frame supplying both fields (2:2) ([BBC ETD 15K][etd15k]).

### 3.A Scene, lighting and exposure

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| Key illuminance | 1500 | 1000-2000 | lux | sets exposure: camera input = scene linear × (E/1500) | undated, likely 1980s-90s | [Strand][strand] | M | no |
| Soft fill | 500 | — | lux | key:fill ≈ 2:1 to 4:1 [DERIVED] | same | [Strand][strand] | M | ratio derived |
| Backlight:key | 1:1 | — | ratio | — | same | [Strand][strand] | M | no |
| Lamp colour temperature | 2950 | 2750-3200 | K | dimmer square law: output = (fader/10)²; fader 7 ≈ 49% ≈ 2950 K; 25% ≈ 2750 K | same | [Strand][strand] | M | no |
| Camera alignment reference | grey scale at 2950 K, 1600 lux | — | — | white-balance camera on 2950 K grey | EMI 2001 era (pre-window, practice continued) | [Pebble Mill: The Cameras][pm-cams] | M | no |
| Iris | f/2.8-f/4 | f/2-f/4 | f-number | depth-of-field only; exposure via key | same | [Strand][strand] | M | no |
| Film lighting ratio | 2:1 | 2:1-3:1 (4:1 special) | ratio | — | 1989+ (sheet reissued 1999) | [Kodak 7248][k7248] | H/[OUT] | no |
| Input decode of game frames | linear EXR | linear or sRGB | — | if sRGB PNG: decode with the standard sRGB curve (IEC 61966-2-1, **not in the notes**; cite before shipping) | — | — | L | **yes**: modern input format, no period source applies |

The scene stage matters more than it looks. CCD cameras of the period handled about **600% of peak white** and a typical video contrast range was about **7.5 stops (180:1)** ([Roberts 2006][roberts2006]). An sRGB PNG holds nothing above 100%, so knee, comet tails and smear would never trigger. Exporting linear EXR from Unity lets those stages behave as they did on real hardware.

### 3.B Lens and optics

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| Sensor/target scanned area (2/3") | 8.8 × 6.6 | — | mm | HFOV = 2·atan(4.4 / f) [DERIVED] | all | [Philips XQ1271][xq1271] | H | no |
| Studio zoom focal range | 9-135 | user | mm | HFOV ≈ 52° to 3.7° [DERIVED] | all | — | L | **yes**: no period lens data found |
| Resolution a lens must pass for 5 MHz on 2/3" | 30.3 | — | lp/mm | 400 TVL ≈ 5 MHz; 15.6 / 20.8 / 30.3 lp/mm for 30 mm / 1" / 2/3" | 1988 data | [Valvo 1988][valvo1988] | H | no |
| Example angle of shot | 36° H → 27° V | — | deg | 4:3 geometry | — | [Strand][strand] | M | no |
| Lens MTF, lateral CA, vignetting, flare, breathing | 0 (off) | 0-1 | rel. | radial blur, RGB radial scale, cos⁴-style falloff | — | — | L | **yes**: no Canon/Fujinon/Angénieux period data found |
| Centre-softness fault ("teardrop", Link 125) | off | on/off | — | localised centre defocus | early 1980s | [Pebble Mill: Link 125][pm-link] | M (anecdote) | **yes** (magnitude) |

### 3.C Pickup: tube (Plumbicon) and CCD

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| **Tube** target transfer gamma | 0.95 | 0.90-1.00 | — | linear sensor; all gamma done in electronics | 1985 | [Philips T10][t10] | H | no |
| Tube modulation depth at 400 TVL (5 MHz), XQ1020 | G 40, R 35, B 50 | XQ1025/L 55; XQ1023R/1025R 55 | % (100% at 40 lines / 0.5 MHz) | per-channel horizontal MTF: gain(5 MHz) = value; fit a Gaussian through (0.5 MHz, 1.0) and (5 MHz, value) [DERIVED method] | 1985 | [Philips T10][t10]; [Valvo 1988][valvo1988] | H | curve shape: yes |
| Tube decay lag (no bias light, low key), XQ1020 | G 10 / 3.5; R 12 / 4; B 15 / 5 | XQ1025L 15/4; XQ1023R 16/5 | % at 60 ms / 200 ms | two-stage fit: residual after k fields = A·r^k; G A 0.157 r 0.861; R A 0.192 r 0.855; B A 0.240 r 0.855 [DERIVED from the H table]; IIR: y = (1−A)x + s, s ← r·s + A(1−r)x | 1985 | [Philips T10][t10] | H (data) / L (model) | model form: yes |
| Tube build-up lag (same conditions) | reaches G 95, R 85, B 70 at 60 ms; ≈100 at 200 ms | — | % | rising edge: single pole r_up = (1 − reached)^(1/3) → G 0.368, R 0.531, B 0.669 [DERIVED] | 1985 | [Philips T10][t10] | H / L | model form: yes |
| Bias-light lag reduction | ×0.5 | 0.3-1.0 | factor | multiply A | 1985-89 | — | L | **yes**: bias-light tables illegible in source |
| Comet-tail threshold (no ACT) | 2.0 | 1.5-3 | × peak white | above threshold, highlight trails along the motion path and blooms | 1988 | [Valvo 1988][valvo1988] | H (mechanism) | tail length: **yes** |
| ACT flyback beam | ~100 | — | µA | ACT raises the comet threshold (amount unknown) | 1985-88 | [Philips T10][t10]; [Valvo 1988][valvo1988] | H | effect size: yes |
| Spectral cut-off: standard / ER / ER+IR | 650 / 900 / 750 | — | nm | affects red-channel response to deep red and IR | 1988 | [Valvo 1988][valvo1988] | H | no |
| Tube S/N (late studio) | 56 | 55-58 | dB | σ = 10^(−S/N/20) of white; spectrum rising with frequency ("white fog" when peaked) | 1985-90 | [Pebble Mill: Link 125][pm-link] (character only) | L | **yes**: no tube camera S/N found |
| Tube registration error | 0.1 | 0-0.3 | % of width | per-channel shift/scale | — | — | L | **yes** |
| **CCD** horizontal resolution | 700 | 700-800 | TVL | limiting resolution exceeds the 5.5 MHz system limit, so it barely affects the output | 1990-93 | [Sony 1993][sony1993]; [Thomson 1542][smg1542] | H | no |
| CCD vertical resolution (EVS) | 450 | 450-550 | lines | vertical filter on field-integrated readout | 1993; 550 = BVP-950P [OUT ~1996] | [Sony 1993][sony1993]; [BVP-950][bvp950] | H / M | no |
| CCD S/N | 62 | 55-62 | dB | white, signal-independent noise added **before** gamma; σ = 0.079% of white (0.56 mV) [DERIVED]; weighting not stated | 1990-93 | [Sony 1993][sony1993] | H | no |
| CCD gain | 0 | 0, +9, +18 (+30 BVP-90) | dB | noise σ × 10^(gain/20); +18 dB = 100% video at 7.5 lx, f/1.4 | 1993 | [Sony 1993][sony1993]; [BVP-950][bvp950] | H | +9 step: yes |
| CCD sensitivity | f/8 at 2000 lx | — | — | at 3200 K, 89.9% reflectance | 1990-93 | [Sony 1993][sony1993] | H | no |
| CCD smear | FIT −140; IT −105 | — | dB | vertical streak above/below highlights, level = highlight × 10^(dB/20) (−105 dB = 5.6×10⁻⁶) [DERIVED]; measurement reference unknown | 1990-93 | [Sony 1993][sony1993] | H (value) / L (reference) | reference: yes |
| CCD registration | 0.05 | — | % all zones (= 0.36 px at 720) [DERIVED] | per-channel offset | 1990-93 | [Sony 1993][sony1993] | H | no |
| Vidicon option (non-broadcast) | gamma 0.74 (0.55-0.85); 600 TVL centre, 450 corners | — | — | — | 1983 datasheet | [Philips XQ1271][xq1271] | H | no |

The lag fit needs a word, because it corrects an earlier inference in the notes. A single-pole filter with about 0.46-0.53 per field matches the 60 ms figure but predicts almost zero lag at 200 ms. The datasheet shows **3.5-5% still remaining at 200 ms**. The two-stage model above passes through both measured points for every tube type. The rising edge is faster for green and much slower for blue (70% reached at 60 ms), so the model must be asymmetric, with separate rise and decay behaviour. That asymmetry is what gives tube cameras their trailing blue-ish smear on dark moving objects.

### 3.D Camera processing

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| Linear matrix | identity | identity only | 3×3 | do not invent off-diagonal terms | — | [WHP034 Add. 5][whp034] (BBC used a "BBC matrix", coefficients not retrieved) | L | **yes** |
| Saturation | 1.00 (generic); 0.80 (BBC look) | 0.7-1.1 | × | BBC menu 40 vs factory 50, read as a ratio | 2002 [OUT] | [WHP034 Add. 5][whp034] | M | ratio interpretation: yes |
| Gamma, generic (ITV/RTÉ) | 0.45, toe slope 4.5 below 0.018 | 0.40-0.50 | — | V = 4.5L for L < 0.018; V = 1.0993·L^0.45 − 0.0993 above [DERIVED constants: value continuity at 0.018] | standard form; 1985-95 use not documented | [Robin 2005][robin2005] | M | constants derived |
| Gamma, BBC "0.4 curve" | 0.40, toe slope 5 | — | — | V = 5L for L < 0.01843; V = 1.1382·L^0.4 − 0.1382 above [DERIVED: value and slope continuity; Roberts gives only exponent and slope] | age of curve not dated | [Roberts 2006][roberts2006] | M | breakpoint: **yes** |
| Gamma adjust range (Plumbicon cameras) | — | 0.4-1.0 | — | — | 1988 | [Valvo 1988][valvo1988] | H | no |
| System assumption for display | 2.8 | — | — | camera pre-corrects for a 2.8 receiver | CCIR texts through 1998 | [BT.470-6][bt470] | H | no |
| Black stretch / black gamma | off | toe slope up to ~8 | — | raise toe slope from 4.5-5 towards 8 | named 1993; numbers 2006 | [Roberts 2006][roberts2006]; [Sony 1993][sony1993] | M | no |
| Black level | 0 (black = blanking) | 0-3 | % of white | System I black − blanking ≈ 0; no 7.5% set-up | all | [BT.470-6][bt470] (RF levels) | H (0) / L (range) | range: yes |
| Knee point | 0.88 | 0.85-0.90 | of white | if V > Kp: V' = Kp + (V − Kp)·s | — | — | L | **yes**: no 1985-95 factory value found |
| Knee slope | for 1.5 stops headroom: s = 0.077 (linear domain) or 0.21 (after 0.45 gamma) | 0.05-0.5; "auto" = DCC | — | s = (Clip − Kp) / (2^H − Kp) in linear; use 2^(0.45H) in the gamma domain [DERIVED, Kp 0.88, Clip 1.03, H 1.5] | BBC 2002 [OUT]; DCC named 1993 | [WHP034 Add. 5][whp034]; [Sony 1993][sony1993] | M | headroom for 1985-95: yes |
| Auto-knee range (1990s CCD) | 600 | — | % of normal light | DCC maps up to 6× into the knee | BVP-950 ~1996 [OUT]; DCC on BVP-90/7A 1993 | [BVP-950][bvp950]; [Sony 1993][sony1993] | M | no |
| Tube-era knee | none (hard clip) | — | — | 1985-89 tube preset: knee off | — | — | L | **yes** |
| White clip | 1.03 | 1.00-1.08 | of white | hard clip after knee | BBC 102-104% (2002) | [WHP034 Add. 5][whp034] | M | 105-108% ITV: **yes** (unverified) |
| Horizontal detail (peaking) | centre 3.25 MHz, gain 0.3 | centre 3-3.5 MHz, gain 0-1 | MHz, × | Y += g · core(BPF(Y), t) · levelDep(Y); keep the boost below 4.43 MHz | — | — | L | **yes**: no period frequency or level found |
| Detail band reference (EMI 2001) | — | 1.5-5.5 | MHz | — | pre-window | [tvstudiohistory: potted history][tsh-potted] | M | no |
| Detail level, BBC vs factory | 12 vs 50; coring 6; level dependence 50 | menu units | — | BBC look = low detail | 2002 [OUT] | [WHP034 Add. 5][whp034] | M | mapping to physical: yes |
| Vertical detail | kernel [−1/4, +1/2, −1/4] across lines | gain 0-1 | — | 2-line enhancement on 1990s Sony | named 1993 | [Sony 1993][sony1993] (feature) | H (feature) / L (kernel) | kernel: **yes** |
| Skin-tone detail suppression | on (1990s Sony) | on/off | — | detail gain → low constant on skin hues | 1993 | [Sony 1993][sony1993] | H (feature) | hue window: yes |

**Equations in this stage, in processing order:** (1) per-channel lag (tubes only); (2) noise σ added to linear signal (CCD) or after the head amplifier (tube); (3) matrix and saturation; (4) OETF (gamma and toe); (5) knee and clip; (6) detail with coring and level dependence. Real cameras differed on whether the knee came before or after gamma. The order is unsourced, which is why the knee-slope row gives both domains.

### 3.E Film origination (16mm/35mm negative)

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| Stock (16mm day/interior) | EXR 7248, EI 100T (64 with 85 filter) | 7291 (1983-89), 7292 320T (1986-92), 7294 320T (1983-86), 7296 500T (1990+), 7293 200T (1992+), 7298 500T (1994+), 7287 200T (1994-96), 7297 250D (1986-97), 7245 50D (1989+) | EI | exposure = scene × EI/100 | per stock (see section 4) | [Kodak chronology][kodakchron]; [Kodak 7248][k7248] | H | no |
| Reversal news stocks | off | 7240 125T, 7239 160D, 7250 400T, 7251 400D | EI | "archive footage" option only | 1975-81 introductions | [Kodak chronology][kodakchron] | H (dates) | use as option: L |
| Grain, 7248 | RMS < 5 | — | diffuse RMS (D 1.0, 48 µm) | grain σ in density, scaled to frame; per-layer grain unknown | 1989+ (sheet 1999) | [Kodak 7248][k7248] | H/[OUT] | amplitude at 576 lines: **yes** |
| Resolving power, 7248 | 80-160 | — | lines/mm | ≈ 800-1600 lines on a ~10 mm 16mm frame [DERIVED] | same | [Kodak 7248][k7248] | H/[OUT] | no |
| 16mm detail on TV | ≈ 1000 | — | TV lines | film sharpness is not the limit at 576 lines; grain is the visible signature | 1996 [OUT] | [Baker & Bulford][trev268baker] | H/[OUT] | no |
| Negative gamma (characteristic slope) | 0.6 | 0.55-0.65 | — | D = D_min + γ·log10(exposure) (toe/shoulder not modelled) | — | — | L | **yes**: Kodak curves only as images |
| Reciprocity | none 1/1000-1/10 s | +1/3 stop at 1 s | stops | — | 1989+ | [Kodak 7248][k7248] | H | no |
| Frame rate & cadence | 25 fps, 2:2 | 24 (imports) | fps | each frame feeds two fields | 1971 practice; BR.265 | [BBC ETD 15K][etd15k]; [BR.265-8][br265] | H | no |
| Gate weave (small screens) | 0.30 | 0.12-0.30 | % of picture height | random walk with weave 0.69-1.73 lines on 576 [DERIVED] | RP 105-1995 base | [SMPTE RP 105][rp105] | H | spectrum: yes |
| Dirt / sparkle | white specks on negative | density per frame | — | negative dirt inverts to white; print dirt is black | — | — | L | **yes** |
| Halation | off | — | — | — | — | — | L | **yes**: not found |
| Super 16 frame | 1.66:1 | — | ratio | 4:3 centre extraction for TX | EBU 1997 [OUT] | [EBU I32][i32] | H/[OUT] | no |

### 3.F Telecine

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| Machine type | flying-spot CRT (Rank Cintel Mk III family / URSA) | CCD line array (Bosch FDL 60, FDL 90, Quadra) | — | see section 4 for dates | 1975-1993 | [Wikipedia: Cintel][cintel]; [FDL60][fdl60] | M | no |
| Video bandwidth | 5.5 | — | MHz | low-pass | 1971 [OUT] | [BBC ETD 15K][etd15k] | H/[OUT] | no |
| Log stage | log10 of film transmission | — | — | L_c = log10(T_c) | 1971 principle | [BBC ETD 15K][etd15k] | H/[OUT] | no |
| Masking | identity | 3×3 on log signals | — | L' = M·L | 1971 principle | [BBC ETD 15K][etd15k] | H (structure) | coefficients: **yes** |
| Gamma attenuator | 0.4 | 0.33 or 0.4 | — | positive: V = 10^(γ·L'); negative: reciprocal law V = 10^(−γ_n·L') | 1971 [OUT] | [BBC ETD 15K][etd15k] | H/[OUT] | γ_n for negative: **yes** |
| "Tarif" master gain | 0 | −2 to +4 | dB | V × 10^(g/20), all channels | 1971 [OUT] | [BBC ETD 15K][etd15k] | H/[OUT] | no |
| Master lift | 0 | ±30 | % | V + lift | 1971 [OUT] | [BBC ETD 15K][etd15k] | H/[OUT] | no |
| Transfer lift | 10 | 0-15 | % | raise blacks on transfer to tape | 1996 [OUT] | [Baker & Bulford][trev268baker] | H/[OUT] | no |
| Contrast compression | 30:1 output vs >1000:1 film | — | ratio | telecine must fit film range into TV range | 1996 [OUT] | [Baker & Bulford][trev268baker] | H/[OUT] | curve: yes |
| Print densities for TV (print path) | white 0.3-0.4; faces +0.2-0.5; detail lost at 2.0-2.5 | optimum 0.5-1.7 | density | maps print density to video | ITU-R versions 1982-1992 | [BR.265-8][br265] | H | no |
| Scene-by-scene grading | per-scene lift/gain/gamma per channel | 17 stored settings per reel (Digigrade) | — | — | 1980s demo | [ADAPT 16mm telecine][adapt16] | M | no |
| Line-array resolution | 1024 | — | pixels/line | FDL 60 CCD 133/134 | 1979-89 | [FDL60][fdl60] | M | no |
| Output format | analogue (Mk III) → 4:2:2 (MK3C 1987, URSA 1989) → 4:4:4 (URSA Gold 1993) | — | — | route into 3.G | — | [Wikipedia: Cintel][cintel] | M | no |
| Grain reduction | off | FDGR 60 (Bosch, from 1983) | — | temporal/spatial filter on grain | 1983+ | [FDL60][fdl60] | M | algorithm: yes |
| Infra-red dirt concealment | off | on (proposed by BBC 1982) | — | — | 1982+ | [BBC Eng Inf 10][enginf10] | H | adoption date: yes |
| Electronic weave correction | off | on (1987 patent) | — | sprocket-edge tracking reduces weave | 1987+ | [US4823204A][us4823204] | H | amount: yes |
| Flying-spot noise, afterglow, aperture correction | — | — | — | — | — | — | L | **yes**: URSA/Mk III specs not found |

### 3.G Studio component and digital processing (Rec. 601, EBU N10)

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| Luma equation | — | — | — | E'Y = 0.299E'R + 0.587E'G + 0.114E'B | 1982+ | [BT.601-5][bt601] | H | no |
| Colour difference | — | — | — | E'CR = 0.713(E'R − E'Y) = 0.500R' − 0.419G' − 0.081B'; E'CB = 0.564(E'B − E'Y) = −0.169R' − 0.331G' + 0.500B' | 1982+ | [BT.601-5][bt601] | H | no |
| 8-bit quantising | Y 16-235; C 128 ± 112 | codes 1-254 usable | code | Y = 219E'Y + 16; CR = 160(E'R − E'Y) + 128; CB = 126(E'B − E'Y) + 128 | 1982+ | [BT.601-5][bt601] | H | no |
| Integer RGB→YCbCr (base 256) | — | — | — | Y = (77R + 150G + 29B)/256; CR = (131R − 110G − 21B)/256 + 128; CB = (−44R − 87G + 131B)/256 + 128 | 1982+ | [BT.601-5][bt601] | H | which products used it: L |
| Super-white / foot-room | +8.7% / −6.8% | — | of white | (254 − 235)/219; (16 − 1)/219 [DERIVED] | 1982+ | [BT.601-5][bt601] | H | no |
| Sampling | 13.5 / 6.75 | — | MHz | 864 total, 720 active Y per line; C co-sited with odd Y | 1982+ | [BT.601-5][bt601] | H | no |
| Bit depth (period kit) | 8 | 8 or 10 | bit | 10-bit Y black 64, white 940 [DERIVED] | 1987 | [Abekas A60][abekas] | H | no |
| Luma filter template | passband 5.75 MHz, ripple ±0.05 dB | — | MHz, dB | stop-band pairs (12 dB / 40 dB) not confirmed | 1995 text | [BT.601-5][bt601] | H / M | stop-band pairing: yes |
| Chroma filter template | passband 2.75 MHz, ripple ±0.05 dB inner, ±0.1 dB outer | — | MHz | — | 1995 text | [BT.601-5][bt601] | M | stop-band: yes |
| Period chroma decimation FIR | 0.14963, 0.22010, 0.26054, 0.22010, 0.14963 | — | taps | 4:4:4 → 4:2:2, "limit 2.5 MHz" | Aug 1987 | [Abekas A60][abekas] | H | no |
| Period luma FIR | −0.05674, 0.01883, 1.07582, 0.01883, −0.05674 | — | taps | DC gain 1.0, slight HF lift | Aug 1987 | [Abekas A60][abekas] | H | no |
| Line-end blanking ramp | on | — | — | values "ramp up from black at the ends of the line" | 1987 | [Abekas A60][abekas] | H | ramp length: yes |
| 4:3 active width | 702 of 720 | — | samples | 52 µs × 13.5 MHz | — | [BT.470-6][bt470]; [xpt guide][xpt] | H / M | no |
| Pixel aspect ratio (625) | 128/117 = 1.0940 | 59/54 = 1.0926 alternative | — | (4/3 × 576)/702 [DERIVED]; neither value is in Rec. 601 itself | — | [xpt guide][xpt] | M | no |
| Analogue component (N10) | Y 700 mV + 300 mV sync; CR/CB 700 mV p-p for 100% bars, 525 mV for 75% | — | mV | no sync on CR/CB; no pass-band limit in the spec | 1985, rev. 1989 | [EBU N10][n10] | H | no |
| EBU RGB → XYZ (D65) | X = 0.4306R + 0.3415G + 0.1784B; Y = 0.2220R + 0.7067G + 0.0713B; Z = 0.0202R + 0.1296G + 0.9393B | — | — | [DERIVED from EBU primaries]; true luminance ≠ transmitted luma weights ("constant-luminance failure", an authentic artefact) | 1975+ | [BT.470-6][bt470]; [EBU Tech 3273][tech3273] | H (inputs) | no |
| Standards conversion (imports) | field-blend | blend / motion-compensated (late window) | — | temporal blend between fields; apertures unknown | MC from ~1988 patents; 1993 review | [SMPTE J. 1993][smpte1993mc]; [US4862267][us4862267] | M | **yes** (apertures) |

### 3.H PAL composite encoding (house and transmitter)

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| Colour difference | — | — | — | U = 0.493(B' − Y'); V = 0.877(R' − Y') | all | [BT.470-6][bt470] | H | no |
| Composite signal | — | — | — | S(t) = Y' + U·sin(ωt) + s_n·V·cos(ωt), ω = 2π·fsc, s_n = +1/−1 on alternate lines (the V-switch) | all | [BT.470-6][bt470] | H | no |
| Subcarrier fsc | 4 433 618.75 | ± 1 (± 5 in another column) | Hz | fsc = 283.75·fH + 25 Hz (check: 4 433 593.75 + 25) | all | [BT.470-6][bt470] | H (value) / M (formula) | no |
| U/V low-pass | < 3 dB at 1.3 MHz; ≥ 20 dB at 3.6 MHz | — | dB | e.g. Gaussian or 2nd-order fitted to both points | all | [BT.470-6][bt470] | H | filter shape: yes |
| Video bandwidth | 5.5 | — | MHz | luma low-pass | all | [BT.470-6][bt470] | H | shape: yes |
| Upper chroma sideband | cut at fsc + 1.066 MHz | — | MHz | asymmetric chroma above ~1.07 MHz | all | [Wikipedia: System I][wiki-sysi] | M | no |
| Luma/chroma timing error | < 50 | — | ns | — | all | [BT.470-6][bt470] | H | no |
| Levels | blanking 0, white 100, sync −43 | — | % (700 mV white, ~300 mV sync) | — | all | [BT.470-6][bt470] | H | no |
| Peak with chroma | 133 | — | % | yellow/cyan 100% bars reach 1.334 [DERIVED] | all | [BT.470-6][bt470] | H | no |
| Burst | 10 ± 1 cycles at 5.6 ± 0.1 µs after 0H; 3/7 of white p-p (= 300 mV p-p) | ±3% amplitude (System I) | — | burst = (3/14)·[−(1/√2)·sin ωt + s_n·(1/√2)·cos ωt], i.e. ±135° to +U [DERIVED form] | all | [BT.470-6][bt470] | H | no |
| Bruch blanking | 9 lines per field | — | lines | burst suppressed around field blanking (line numbers garbled in source) | all | [BT.470-6][bt470] | H / M | line numbers: check PDF |
| Line timing | 64 µs; blanking 12 µs; front porch 1.5; sync 4.7 ± 0.2; sync rise 0.25 ± 0.05 (System I) | — | µs | — | all | [BT.470-6][bt470] | H | no |
| Field timing | 25H + line blanking; equalising 2.35 µs; broad 27.3 µs; 2.5H sequences | — | — | — | all | [BT.470-6][bt470] | H | no |
| Transmitter group-delay pre-correction | −170 | — | ns at fsc | all-pass network before modulation | all | [BT.470-6][bt470] | H | mid-band values: yes |
| Legaliser | clip to −33 … +133% | luma 100-103% | % | PAL's own limits; broadcaster thresholds unknown | — | [BT.470-6][bt470] | H (PAL) / L | broadcaster thresholds: **yes** |
| 4 fsc sampling | 17.734475 MHz; 1135 + 4/625 samples per line; 922.19 per active line | — | — | [DERIVED] | all | [BT.470-6][bt470] | H | no |

**Decoder inverse (for every decode pass).** U_d = 2·LPF[S·sin ωt]; V_d = 2·s_n·LPF[S·cos ωt]; R' = Y' + 1.140V; B' = Y' + 2.028U; G' = Y' − 0.394U − 0.581V [DERIVED from the BT.470 weights].

### 3.I Videotape formats and generations

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| TVL ↔ bandwidth | — | — | — | BW(MHz) = TVL × (4/3)/(2 × 52 µs) = TVL × 0.01282 | — | [videouniversity][vu] | M | no |
| **1" Type C** luma | 5.5 | — | MHz | composite pass-through; no added cross-colour | 1978+ | [videouniversity][vu]; [NFSA][nfsa] | M | no |
| 1" C S/N | 47 (practical) | 43-56 | dB | 43 table; ~47 practical; 56 "sales" | — | [videouniversity][vu]; [Doom9][doom9] | M | no |
| 1" C TBC quantising | −48 | — | dB | 8-bit TBC re-quantises every play | — | [Doom9][doom9] | M | no |
| 1" C dropouts | 1 | — | per hour | line-repeat DOC (copy line above, same field) | — | [Doom9][doom9] | M (anecdote) | rate: yes |
| 1" C resolution | 430 | — | TVL | — | — | [vhs-decode wiki][vhsdwiki] | M | no |
| 1" C FM de-emphasis (decoder constant) | τ 180 ns, 9.53 dB | — | — | "These need tweaking" | — | [vhs-decode typec.py][vhsd-typec] | M (code) | yes |
| **Betacam (oxide)**, BVW-75P | Y 25 Hz-4.0 MHz +0.5/−6 dB; C 1.5 MHz +0.5/−3 dB | — | MHz | component; no PAL artefacts added on tape | 1982+ | [BVW-75 spec][bvw75] | H | no |
| Betacam (oxide) S/N; K; Y/C delay | Y > 46, C > 48; K < 4%; Y/C < 20 ns | — | dB, %, ns | — | 1982+ | [BVW-75 spec][bvw75] | H | no |
| **Betacam SP (metal)**, BVW-75P | Y to 5.5 MHz +0.5/−3 dB; C 1.5 MHz +0.5/−1.5 dB; S/N > 46 / > 48; K < 3%; Y/C < 20 ns | dealer table: Y 4.5 MHz, S/N > 51 / > 53 | — | criteria differ between sources | 1986 JP, 1987 intl | [BVW-75 spec][bvw75]; [videouniversity][vu]; [DVinfo][dvinfo] | H / M | no |
| Betacam / SP FM ranges | Y 4.4-6.4 / 6.8-8.8; C 4.0-5.7 / 5.6-7.3 | — | MHz | CTDM chroma | — | [Betacam format][betafmt] | M | no |
| Betacam / SP resolution | 300 → 340 (Wikipedia) or 320 → 360 (vhs-decode wiki) | — | TVL | — | — | [Wikipedia: Betacam][wiki-betacam]; [vhs-decode wiki][vhsdwiki] | M | no |
| **U-matic** LB / HB colour-under | 685.991 / 983.803 | — | kHz | colour-under chroma | 1971+; SP 1986 | [U-matic format][umatic]; [NFSA][nfsa] | M | no |
| U-matic S/N; resolution | > 46; LB/HB 250, HB-SP 320 | — | dB; TVL | — | — | [U-matic format][umatic]; [vhs-decode wiki][vhsdwiki] | M | no |
| BVU-800P (high band) | 370 colour / 260 mono TVL; > 46 dB; K < 3%; Y/C < 25 ns | — | — | — | — | [BVU-800 spec][bvu800] | H | no |
| **MII** | Y 5.0, C 1.8 MHz; > 47 / > 50 dB | — | — | component | 1986 | [videouniversity][vu]; [NFSA][nfsa] | M | no |
| **D1 / D5** | 4:2:2, Y ≈ 5.75 MHz | S/N 54 to > 60 dB | — | re-quantise 8-bit (D1) | D1 1987; D5 1993 | [videouniversity][vu]; [NFSA][nfsa] | M | no |
| **D2 / D3** | composite digital, 4 fsc, 8-bit | — | — | PAL coding kept; quantise to 8 bits at 4 fsc | D2 1988; D3 1991 or 1992 | [Wikipedia: D-2][d2]; [NFSA][nfsa] | M | no |
| **Digital Betacam** | 10-bit 4:2:2, DCT ≈ 2.34:1, 90 Mb/s | — | — | mild DCT blocking at most; treat as near-transparent | 10 Jun 1993 | [Wikipedia: Betacam][wiki-betacam] | M | DCT artefact level: yes |
| Generation noise | — | 1-6 generations | — | S/N_N = S/N_1 − 10·log10(N): −3.0, −4.8, −6.0, −7.8 dB at N = 2, 3, 4, 6 | — | inference supported by [Videomaker][videomaker] ("six times the weeds") | L | **yes** (no measured per-dub loss) |
| Colour-under generations | repeat full filter chain per pass | — | — | bandwidth loss compounds, not only noise | — | — | L | **yes** |
| Generations in a 1990 chain | 3 before TX | 2-4 | — | "third-generation on-air masters were common" | US-leaning practice | [Doom9][doom9] | M | UK/Irish count: yes |
| Jitter on PAL | — | — | — | phase jitter shows as **saturation** change, not hue | 1981 [OUT] | [Hi-Fi Choice 23][hfc23] | H/[OUT] | no |

### 3.J RF transmission and the path to the aerial (System I)

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| Channel | 8 | — | MHz | — | all | [BT.470-6][bt470] | H | no |
| Vestigial sideband | 1.25 MHz, 20 dB down at −1.25 MHz | — | — | VSB/Nyquist slope in receiver IF | all | [BT.470-6][bt470] | H | slope shape: yes |
| Modulation | negative AM (C3F): sync 100, blanking 76 ± 2, white 20 ± 2 | — | % peak carrier | RF = 1 − 0.8·(signal normalised 0-1 from sync to white) [DERIVED mapping] | all | [BT.470-6][bt470] | H | no |
| Sound | FM +5.9996 MHz, ±50 kHz, 50 µs pre-emphasis; vision:sound 20:1 | — | — | 6 MHz beat on poor traps | all | [BT.470-6][bt470] | H | beat level: yes |
| NICAM-728 | +6.552 MHz, DQPSK, 728 kbit/s, vision:NICAM 100:1 | — | — | optional 6.55 MHz beat | BBC test 1986; IBA 1989; BBC promoted 1991 | [BT.470-6][bt470]; [Wikipedia: NICAM][wiki-nicam] | H / M | beat level: yes |
| Irish VHF channels (vision) | B: 53.75 | A 45.75 … J 223.25 | MHz | — | 1961+ | [Wikipedia: System I][wiki-sysi] | M | no |
| Maghera (Clare) | VHF Channel B (Band I) | + Channel E simulcast from 1993 | — | — | 1963-1999 | [Wikipedia: Maghera][maghera] | M | no |
| Thermal noise (snow) | weighted S/N 45 | 20-55 | dB | add Gaussian noise to demodulated composite **before** chroma decoding (gives coloured confetti) | — | — | L | **yes**: BT.654 grade tables not obtained |
| Impulse interference | off | rate, length | — | negative modulation drives the carrier towards sync, so impulses show **black** and can upset sync | — | derived from [BT.470-6][bt470] levels | L | **yes** |
| Echoes (ghosts) | none | up to 3 echoes, 0.2-10 µs, down to −6 dB | µs, dB | y(t) = x(t) + Σ a_k·x(t − τ_k); 1 µs ≈ 300 m extra path | — | — | L | **yes**: no period multipath statistics |
| Deflector hop | off | 1-2 re-transmissions | — | each hop: add noise + echo + occasional outage | documented 1997; Dáil debates 1991 and 1994 | [Irish Times 1997][irishtimes]; [Dáil 1991][dail1991]; [Dáil 1994][dail1994] | M | impairment levels: **yes** |
| MMDS | off | on | — | 2.5 GHz, ~30 hilltop sites | 1991+ | [Irish Times 1997][irishtimes] | M | impairments: yes |
| Picture grade scale | — | 5 imperceptible … 1 very annoying | grade | UI label for noise/ghost sliders | 1992 | [BT.500-5][bt500] | H | grade ↔ dB mapping: **yes** |

### 3.K Domestic receiver decoding

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| IF SAW passband (PAL I) | 33.5-39.5 | — | MHz | sets IF response | Matsui CTN chassis (year not stated) | [Matsui 1410R][matsui] | M | no |
| Y/C separation | notch at fsc | notch / comb (comb not period) | — | auto-tuned to the crystal: centre exactly 4.433619 MHz | 1994 datasheet | [TDA8362][tda8362] | H | no |
| Notch depth | −20 | −15 to −30 | dB | ~10% of chroma leaks into luma as dot pattern [DERIVED] | same chassis | [Matsui 1410R][matsui] | M | range: yes |
| Notch −3 dB width | 1.75 | 1.5-2.0 | MHz | 2nd-order notch, Q = fsc/BW ≈ 2.2-3.0 [DERIVED] | — | — | L | **yes** |
| Chroma band-pass | fsc ± 1.3 | — | MHz | 2nd-order | — | — | L | **yes** |
| Luma peaking | 0.2 | 0-1 | × | control pin exists on TDA836x | 1994 | [TDA8362][tda8362] | H (feature) | value: yes |
| Luma delay line | matches chroma path | — | ns | integrated delay; value unknown | 1994 | [TDA8362][tda8362] | H (feature) | value: **yes** |
| PAL decoder | PAL-D (delay-line) | PAL-S option | — | U_out(n) = ½[U(n) + U(n−1)], V likewise after V-switch correction; halves vertical chroma resolution | mid-1980s+ | [Wikipedia: PAL-S][wiki-pals]; [Hanover bars][wiki-hanover] | M | no |
| Phase error → saturation | — | — | — | PAL-D: (U + jV)·cos φ (saturation loss); PAL-S: alternate lines at +φ and −φ (Hanover bars) [DERIVED] | — | [Hanover bars][wiki-hanover] | M (mechanism) / L (formula) | no |
| Baseband delay line | 64.0 (63.94-64.06) | — | µs | switched-capacitor, 3 MHz clock | Dec 1994 datasheet | [TDA4661][tda4661] | H | no |
| Delay-line non-delayed path | 60 (40-80) | — | ns | chroma/luma timing offset | 1994 | [TDA4661][tda4661] | H | no |
| Delay-line noise | S/N 54 weighted; ≤ 1.2 mV RMS | — | dB | — | 1994 | [TDA4661][tda4661] | H | no |
| Decoder chip | TDA3565 + delay line | TDA8361/2 one-chip (1994) | — | black clamp from red-channel black level | 1986 | [TDA3565][tda3565] | H | control ranges (~30 dB): L |
| Comb filter | off | — | — | assume none in 1985-95 consumer sets | — | — | L | **yes** (unverified assumption) |
| S-video / RGB SCART input | trap off | — | — | full-bandwidth luma, no dot crawl | 1994 | [TDA8362][tda8362] | H | no |

### 3.L CRT display and viewing

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| Home phosphors (Philips A34EAC, 14") | R 0.635, 0.340; G 0.315, 0.600; B 0.150, 0.060 | — | CIE x, y | build RGB→XYZ from these + white; convert to output display space | 1986 | [Philips T08][t08] | H | no |
| Studio monitor primaries (EBU) | R 0.64, 0.33; G 0.29, 0.60; B 0.15, 0.06 | — | CIE x, y | — | 1975+ | [BT.470-6][bt470]; [EBU Tech 3273][tech3273] | H | no |
| White point | D65 (x 0.313, y 0.329; 6500 K + 7 MPCD) | D65 / 9300 K | — | 9300 K option is commonly claimed but **unsourced** | 1986 | [Philips T08][t08] | H (D65) | 9300 K: **yes** |
| Display gamma | 2.35 (studio monitor) | 2.2-2.8 | — | V^γ; BT.470 assumes 2.8; Tech 3273 example measured 2.30 | 1993-2006 | [Roberts 2006][roberts2006]; [EBU Tech 3273][tech3273]; [BT.470-6][bt470] | M | home-set value: **yes** |
| Peak luminance: tube / home / monitor / lab | 165 / 100-200 / 80 / 70 | — | cd/m² | — | 1986 / — / 1993 / 1992 | [Philips T08][t08]; [EBU Tech 3273][tech3273]; [BT.500-5][bt500] | H (except home: L) | home: yes |
| Black floor (home, room light) | peak/30 | peak/30-peak/160 | cd/m² | display contrast "at best 30:1"; monitor ≥ 160:1 | 1996 [OUT] / 1993 | [Baker & Bulford][trev268baker]; [EBU Tech 3273][tech3273] | H | no |
| Mask (14" in-line) | slotted mask, vertical stripes, 0.65 mm pitch | aperture grille with 1-3 damping wires | mm | 280.8 mm / 0.65 mm ≈ 432 triads across the width [DERIVED]: fewer than 720 samples, so the mask limits detail on 14" | 1986 | [Philips T08][t08]; [Wikipedia: Aperture grille][wiki-ag]; [repairfaq][repairfaq] | H / M | larger-tube pitch: **yes** |
| Screen sizes | 51 cm (20"/21" FS) | 34, 37, 42, 51, 59, 66 cm | cm | — | 1986 | [Philips T08][t08] | H | no |
| Faceplate transmission | 68 | — | % | ambient reflections attenuated twice (in and out) | 1986 | [Philips T08][t08] | H | no |
| Field rate / flicker | 50 Hz | 50 / 100 Hz (premium, ~1990) | Hz | 100 Hz = each field shown twice | ~1990 | [Wikipedia: Flicker-free][wiki-flicker]; [Grundig 1990][grundig1990] | M / L | no |
| Viewing distance | 8-9 H (2.5-3 m, 20-21") | 4-9 H | picture heights | 21" picture height ≈ 0.32 m [DERIVED]; lab 6H preferred | 1992 lab | [BT.500-5][bt500] | H (lab) / L (home) | home: yes |
| Overscan | 6 | 3-10 | % per edge | crop and scale | — | — | L | **yes**: not found |
| Spot size, halation, SVM, convergence error | — | — | — | — | — | — | L | **yes**: not found |

### 3.M Home VHS (PAL) record and playback

| Parameter | Default | Range allowed | Units | Equation / algorithm | Years valid | Source (URL) | Conf. | Stand-in? |
|---|---|---|---|---|---|---|---|---|
| FM luma carrier | sync tip 3.8, peak white 4.8 (dev. 1.0) | ± 0.1 | MHz | FM-less approximation: emphasis → clip → de-emphasis → low-pass | 1985+ | [JVC HR-S10EG p.39][jvc39]; [Beeching 1985][beeching] | H | no |
| Pre/de-emphasis | first-order shelf, τ 1.3 µs, ×5 (+13.98 dB) | τ 1.25-1.35 µs | — | H(s) = (1 + 5sτ)/(1 + sτ) on record, inverse on play; vhs-decode: mid 273 755.82 Hz, Q 0.462 | IEC 774-1 (1994) via code | [vhs-decode vhs.py][vhsd-vhs]; [JVC p.39][jvc39] | M (spec via code) | no |
| White/dark clip after emphasis | on | — | — | clipping the emphasised spike causes the trailing streak | — | — | L | **yes** (overshoot % unsourced; stand-in 10-20%, 1-2 px) |
| Non-linear de-emphasis | SP: scaling 0.5, exp 0.06; LP: 0.1, 0.12 | — | — | high-pass 820 kHz; code says values "probably not correct" | — | [vhs-decode vhs.py][vhsd-vhs] | L (code) | **yes** |
| Luma low-pass (colour mode) | 3.38 | 3.3-3.4 | MHz | 6th order (vhs-decode) | 1985 | [Beeching 1985][beeching]; [vhs-decode vhs.py][vhsd-vhs] | H / M | no |
| Luma bandwidth, LP | 2.67 | — | MHz | SP × (1.9/2.4) [DERIVED from NTSC code ratio] | — | [ntsc-rs standard.rs][ntscrs-std] [NTSC] | L | **yes** |
| Colour-under | 626.953 | — | kHz | (40 + 1/8)·fH [DERIVED]; per-line phase rotation for crosstalk cancel | 1985+ | [JVC p.40][jvc40]; [Beeching 1985][beeching] | H | no |
| Chroma bandwidth | 0.4 | 0.3-0.5 | MHz | low-pass U/V; halve vertical chroma resolution (line blend) | — | [Wikipedia: VHS][wiki-vhs] (~300 kHz, not PAL-specific); [videouniversity][vu] | M | exact PAL value: yes |
| Luma S/N (SP) | 41 | — | dB | σ = 0.89% of white [DERIVED]; apply coring (cored areas measure ~10 dB better) | — | [Wikipedia: VHS][wiki-vhs]; [Hi-Fi Choice 23][hfc23] | M | LP value: **yes** |
| Chroma delay | 4.7 px at 13.5 MHz (LP) | 3.8-11 px | px | ntsc-rs SP/LP 279/349 ns; ntscQT 628/838 ns | — | [ntsc-rs standard.rs][ntscrs-std]; [ntscQT][ntscqt] [NTSC] | L | **yes** (no PAL value) |
| Head switch | 6-8 lines before field sync | — | lines | bottom-of-field band shifted horizontally (ntsc-rs: up to 72 px ≈ 5 µs [NTSC]) | 1985 | [Beeching 1985][beeching]; [ntsc-rs ntsc.rs][ntscrs-ntsc] | H (position) / L (shift) | shift: yes |
| Tracking noise band | 14 | 0-20 | lines | ntsc-rs 12 rows × 312.5/262.5 [DERIVED] | — | [ntsc-rs standard.rs][ntscrs-std] [NTSC] | L | **yes** |
| Timebase jitter | ≤ 100 | 0-100 | ns | line-to-line horizontal displacement; PAL shows saturation flicker | 1988 patent | [EP0289046A2][ep0289046]; [Hi-Fi Choice 23][hfc23] | H | spectrum: yes |
| Dropouts | rare | rate | per min | 1-line (64 µs) DOC fills from previous line | 1985 | [Beeching 1985][beeching] | H (DOC) | rate: **yes** |
| Tape speed / writing speed | SP 2.339 cm/s; writing 4.86 m/s; LP 1.17 cm/s | SP/LP only (no EP in PAL) | — | — | 1985 | [Beeching 1985][beeching]; [Wikipedia: VHS][wiki-vhs] | H / M (LP implied) | LP: confirm |
| Resolution | 240 | — | TVL | ≈ 3.1 MHz [DERIVED] | — | [Wikipedia: VHS][wiki-vhs] | M | no |

### 3.N How these tables confirm or correct the Unity "Broadcast" feature

| Unity setting | What the sources say | Verdict |
|---|---|---|
| Camera knee 0.88 / slope 0.4 | No 1985-95 knee value was found, so 0.88 is a reasonable stand-in (85-90%). The only sourced practice is BBC 2002: clip 102-104% with about **1.5 stops of headroom** ([WHP034][whp034]). Slope 0.4 reaches a 1.03 clip at a signal of 1.255. That is only **0.33 stops of headroom in the linear domain, or 0.73 stops in the gamma domain** [DERIVED]. | **Correct the slope.** Use about 0.08 (linear) or 0.21 (gamma domain) for a 1990s CCD camera. Make the 1985-89 tube preset a hard clip with no knee. Label all of it as stand-in. |
| PAL encode/decode at 922 samples/line | 4 fsc × 52 µs = **922.19** samples per active line [DERIVED from [BT.470-6][bt470]] | **Confirmed**, if 922 is the active line. The full line is 1135 samples plus 4 extra per frame (the 25 Hz offset), so subcarrier phase must not reset per line. |
| Chroma low-pass 1.3 MHz | BT.470: under 3 dB at 1.3 MHz, at least 20 dB down at 3.6 MHz ([BT.470-6][bt470]) | **Confirmed** for the encoder. Add the transmitter's upper-sideband cut at fsc + 1.066 MHz and a separate receiver band-pass. VHS needs a much narrower 0.3-0.5 MHz. |
| 40 ns chroma delay | BT.470 tolerance is under 50 ns; TDA4661 non-delayed path 40-80 ns; Betacam under 20 ns; BVU under 25 ns | **Plausible** for studio and receiver. Far too small for VHS, where emulator constants run 280-840 ns (NTSC-derived, unsourced for PAL). |
| Delay-line PAL | PAL-D was standard: TDA4661 64.0 µs line, Hanover bars cancelled at the cost of saturation ([TDA4661][tda4661]; [Hanover bars][wiki-hanover]) | **Confirmed.** Add the −20 dB notch Y/C separation that set the cross-colour level ([Matsui 1410R][matsui]) and a PAL-S option. |
| VHS tape options | PAL VHS: FM 3.8/4.8 MHz, emphasis 1.3 µs ×5, luma LPF 3.3-3.4 MHz, colour-under 626.953 kHz, head switch 6-8 lines before field sync, SP and LP only | **Check the Unity code.** If it uses ntsc-rs/ntscQT defaults (SP luma 2.4 MHz, EP mode), it is **too soft for PAL SP and offers a speed PAL never had**. |

---

## 4. Era lock, 1985-1995

### Availability windows (machine-readable rules for hiding options)

| Option | First year | Last year in window | Source | Conf. |
|---|---|---|---|---|
| 3-tube Plumbicon studio camera (Link 125, Marconi Mk IX, Philips LDK-5/6) | before 1985 | 1995 (BBC still bought tube Thomson 1531s in 1989) | [tvstudiohistory: potted history][tsh-potted] | M |
| Thomson 1542 CCD studio camera (BBC) | Dec 1990 (TC1); TC1/TC2 1991; TC3/TC4 1992; Elstree ~1994 | 1995 | [tvstudiohistory][tsh-potted]; [SMG 1542][smg1542] | M / H |
| BTS LDK 90 (LWT Studio 10) | 1988 | 1995 (later 91/93 update) | [tvstudiohistory: London Studios][tsh-lwt] | M |
| Hitachi SK-F710 (LWT Studios 1-3; tube or CCD unconfirmed) | 1989-91 | 1995 (to 1997) | [tvstudiohistory: London Studios][tsh-lwt] | M |
| Hitachi SK-F3 (LWT Studio 5, GMTV) | 1993 | 1995 | [tvstudiohistory: London Studios][tsh-lwt] | M |
| Sony 2/3" FIT CCD (BVP-370/375/90), auto-knee DCC | on sale by 1993 (earliest year not sourced) | 1995 | [Sony 1993][sony1993] | H |
| 2" Quad VTR | 1956 | legacy | [NFSA][nfsa] | M |
| 1" Type C | 1978 | 1995 | [NFSA][nfsa]; [EBU TR 268 (C4)][trev268daubney] | M / H |
| U-matic LB/HB; U-matic SP | 1971; 1986 | 1995 | [NFSA][nfsa] | M |
| Betacam (oxide) | 1982 (NFSA: 1984) | 1995 | [Wikipedia: Betacam][wiki-betacam]; [NFSA][nfsa] | M |
| Betacam SP | 1986 Japan / 1987 international | 1995 | [Wikipedia: Betacam][wiki-betacam] | M |
| RTÉ Betacam-family production | 1985 (RTÉ says "Betacam-SP 1985-2001"; SP itself is 1987+) | 1995 | [RTÉ Archives: Betacam][rte-beta] | H (with date caveat) |
| MII | 1986 | 1995 | [NFSA][nfsa] | M |
| D1 | 1987 | 1995 | [NFSA][nfsa] | M |
| D2 | 1988 | 1995 | [Wikipedia: D-2][d2] | M |
| D3 | 1991 (Wikipedia) / 1992 (NFSA) | 1995 | [Wikipedia: D-2][d2]; [NFSA][nfsa] | M |
| D5; Digital Betacam | 1993; 10 June 1993 | 1995 | [NFSA][nfsa]; [Wikipedia: Betacam][wiki-betacam] | M |
| VHS, Betamax, V2000 (PAL home) | in use 1985 | 1995 (end dates not sourced) | [Beeching 1985][beeching] | H |
| S-VHS | 1987 | 1995 | [NFSA][nfsa] | M |
| Video8 / Hi8 | year not sourced | — | — | gap |
| Rank Cintel Mk III / Mk IIIC | 1975 / 1977 | 1995 | [Wikipedia: Cintel][cintel] | M |
| Mk IIIB progressive; MK3C 4:2:2 | 1987 | 1995 | [Wikipedia: Cintel][cintel] | M |
| URSA 4:2:2; URSA Gold 4:4:4 | 1989; 1993 | 1995 | [Wikipedia: Cintel][cintel] | M |
| Bosch FDL 60 (60C 1987) | 1979 | made to 1989 | [FDL60][fdl60] | M |
| FDL 90; Quadra | 1989; 1993 | 1995 | [FDL60][fdl60] | M |
| Electronic weave correction | 1987 (patent filed) | 1995 | [US4823204A][us4823204] | H |
| Kodak 7291 100T / 7294 320T | 1983 | 1989 / 1986 | [Kodak chronology][kodakchron] | H |
| Kodak 7292 320T (T-grain) | 1986 | 1992 | [Kodak chronology][kodakchron] | H |
| Kodak 7297 250D; 5295 400T | 1986 | 1997 / — | [Kodak chronology][kodakchron] | H |
| EXR 7248 100T; 7245 50D; 5296 500T (35mm) | 1989 | 1995 (5296 to 1995) | [Kodak chronology][kodakchron] | H |
| EXR 7296 500T (16mm) | 1990 | 1995 | [Kodak chronology][kodakchron] | H |
| EXR 7293 200T | 1992 | 1995 | [Kodak chronology][kodakchron] | H |
| EXR 7298 500T; 7287 200T | 1994 | 1995 | [Kodak chronology][kodakchron] | H |
| NICAM stereo (UK) | BBC test 18 Jul 1986; IBA roll-out 1989; BBC promoted 31 Aug 1991 | 1995 | [Wikipedia: NICAM][wiki-nicam] | M |
| NICAM (RTÉ) | not found | — | — | gap |
| Maghera VHF Channel E simulcast | 1993 | 1995 | [Wikipedia: Maghera][maghera] | M |
| Irish UHF (only 4 mains + 11 relays) | mid-1988 status | — | [Wikipedia: System I][wiki-sysi] | M |
| MMDS (Ireland) | 1991 | 1995 | [Irish Times 1997][irishtimes] | M |
| Deflectors | by 1991 (Dáil debate) | 1995 | [Dáil 1991][dail1991]; [Irish Times 1997][irishtimes] | M / L |
| PALplus (Channel 4) | Oct 1994 | 1995 | [Wikipedia: PALplus][wiki-palplus] | M |
| RTÉ widescreen (Network 2, system not stated) | 1995 | 1995 | [Wikipedia: PALplus][wiki-palplus] | M |
| PAL-D delay-line receiver (TDA3565-class) | 1986 datasheet | 1995 | [TDA3565][tda3565] | H |
| One-chip TV processor (TDA8361/2) | March 1994 datasheet (earlier versions possible) | 1995 | [TDA8362][tda8362] | H |
| 100 Hz IDTV set (Grundig) | ~1990 | 1995 | [Grundig 1990][grundig1990] | L |
| Motion-compensated standards conversion | ~1988 (patents) | 1995 | [US4862267][us4862267]; [SMPTE J. 1993][smpte1993mc] | M |

### Year by year

| Year | Cameras | Pro tape | Telecine / film | Transmission and home |
|---|---|---|---|---|
| 1985 | Tube Plumbicon studios; RTÉ news nearly all video ENG ([RTÉ ENG][rte-ent]) | 1" C, U-matic, Betacam; RTÉ Betacam-era starts ([RTÉ][rte-beta]) | Mk III/IIIC, FDL 60; 7291, 7294 | PAL I; RTÉ One VHF; VHS/Beta/V2000 homes |
| 1986 | as 1985 | U-matic SP, MII; Betacam SP in Japan | 7292, 7297, 5295 arrive; 7294 ends | BBC NICAM test (18 Jul); TDA3565 decoder data |
| 1987 | as 1985 | Betacam SP international; D1 | MK3C 4:2:2, Mk IIIB; FDL60C; weave-correction patent | S-VHS |
| 1988 | LWT Studio 10 BTS LDK 90 | D2 | — | Irish UHF still limited (mid-1988) |
| 1989 | BBC buys tube Thomson 1531; LWT SK-F710s begin (1989-91) | — | URSA; FDL 90; EXR 7248, 7245, 5296; 7291 ends | IBA NICAM roll-out |
| 1990 | BBC TC1 CCD Thomson 1542 (Christmas) | — | EXR 7296 | 100 Hz IDTV sets appear (L) |
| 1991 | 1542 in TC1/TC2 | D3 (per Wikipedia) | — | BBC promotes NICAM (31 Aug); MMDS starts; deflector debate in Dáil |
| 1992 | 1542 in TC3/TC4 | D3 (per NFSA); Channel 4 chooses D5/D3 | EXR 7293; 7292 ends | — |
| 1993 | Sony FIT CCD range with DCC catalogued; LWT Studio 5 SK-F3 | Digital Betacam (June), D5 | URSA Gold 4:4:4; Quadra | Maghera Channel E simulcast; PALplus trials (IFA) |
| 1994 | BBC Elstree to CCD (~1994) | — | EXR 7298, 7287 | Channel 4 PALplus (Oct); one-chip TDA836x sets; deflector debate (Dáil) |
| 1995 | Father Ted series 1 at London Studios ([Wikipedia][wiki-ft]) | — | 5296 ends | RTÉ widescreen on Network 2; BT.1197 PALplus standard (Oct) |

---

## 5. Sample looks (settings sheets)

Each sheet lists the stage settings. Values point back to the section 3 rows. **Stand-in** values are named as such, so a render log will carry the label forward.

### (a) 1995 sitcom studio, CCD multi-camera, digital master, off-air on RTÉ VHF to a 21" set ("Father Ted-like")

Father Ted was made by Hat Trick for **Channel 4** and recorded at The London Studios ([Wikipedia: Father Ted][wiki-ft]). The RTÉ VHF delivery below follows the brief: it is a household path, not a claim about how the show was first seen. The studio's cameras were Hitachi SK-F710s; whether they were CCD models is **unconfirmed** ([tvstudiohistory][tsh-lwt]).

| Stage | Setting | Value | Basis |
|---|---|---|---|
| A | Key / fill / back | 1500 / 500 / 1500 lux, flat 2:1-3:1 | [Strand][strand] |
| A | Lamp CCT, camera balance | 2950 K, balanced | [Strand][strand]; [Pebble Mill][pm-cams] |
| B | Iris / zoom | f/4; 9-135 mm | [Strand][strand]; zoom stand-in |
| C | Pickup | 3 × 2/3" FIT CCD, 700 TVL, S/N 62 dB, smear −140 dB, registration 0.05%, gain 0 dB | [Sony 1993][sony1993] (SK-F710 type unconfirmed) |
| D | Matrix / saturation | identity / 1.00 (commercial broadcaster) | stand-in |
| D | Gamma | 0.45, toe 4.5 < 0.018 | [Robin 2005][robin2005] |
| D | Knee / clip | 0.88, slope 0.21 (gamma domain, 1.5 stops) or DCC on; clip 1.03 | stand-in knee; [WHP034][whp034] |
| D | Detail | H peaking 3.25 MHz, gain 0.4, coring on; V [−¼, ½, −¼] 0.3; skin-tone detail on | stand-in; [Sony 1993][sony1993] (features) |
| G | Graphics/DVE pass | 1 × Rec. 601 8-bit, Abekas FIRs, line-end ramp | [BT.601-5][bt601]; [Abekas][abekas] |
| H | House composite | PAL I encode/decode once | [BT.470-6][bt470] |
| I | Master / TX | Digital Betacam or D3 (format **unconfirmed** for Father Ted), 2 generations, near-transparent | [Wikipedia: Betacam][wiki-betacam]; [EBU TR 268][trev268daubney] |
| I | Location inserts | either 16mm (look c) or Betacam SP 1 generation | format unconfirmed ([Wikipedia: Father Ted][wiki-ft]) |
| J | Transmitter | PAL I, −170 ns pre-correction, VSB 1.25 MHz | [BT.470-6][bt470] |
| K | RF | Maghera Channel B 53.75 MHz, weighted S/N 48 dB, no echo | [Maghera][maghera]; S/N stand-in |
| L | Receiver | notch −20 dB at fsc, width 1.75 MHz, PAL-D 64 µs, peaking 0.2 | [Matsui][matsui]; [TDA4661][tda4661]; width stand-in |
| M | CRT | 51 cm FS slot mask (pitch stand-in), Philips phosphors, D65, gamma 2.35 (stand-in for home), peak 150 cd/m², black peak/30, overscan 6%, 50 Hz, viewed at 8-9 H | [Philips T08][t08]; [Baker & Bulford][trev268baker] |

### (b) 1987 RTÉ studio, tube camera, Betacam or 1" C

| Stage | Setting | Value | Basis |
|---|---|---|---|
| A | Lighting | 1500 lux key, 2950 K | [Strand][strand] |
| C | Pickup | 3-tube Plumbicon (RTÉ model **not found**), target gamma 0.95 | [Philips T10][t10] |
| C | MTF at 5 MHz | G 40%, R 35%, B 50% | [Philips T10][t10] |
| C | Lag | XQ1020 two-stage fit, × 0.5 for bias light | [Philips T10][t10]; bias factor stand-in |
| C | Comet tail | threshold 2 × peak white (no ACT) | [Valvo 1988][valvo1988] |
| C | Noise / registration | 56 dB rising-spectrum; 0.1% | stand-ins |
| D | Gamma | 0.45 / 4.5 toe (RTÉ curve unknown) | [Robin 2005][robin2005] |
| D | Knee / clip | knee off, hard clip 1.03 | stand-in; [WHP034][whp034] |
| D | Detail | H peaking 3.25 MHz, gain 0.5, coring low (tube noise shows as "fog" when peaked) | stand-in; [Pebble Mill][pm-link] |
| I | Tape | Betacam oxide: Y 4.0 MHz (−6 dB), C 1.5 MHz, S/N 46/48 dB, Y/C < 20 ns; or 1" C: 5.5 MHz, 47 dB, 8-bit TBC −48 dB, line-repeat DOC | [BVW-75][bvw75]; [Doom9][doom9] |
| I | Generations | 3 (noise −4.8 dB) | [Doom9][doom9]; 10·log10 model (L) |
| J-M | TX/receive | as (a), receiver TDA3565-class PAL-D (1986) | [TDA3565][tda3565] |

### (c) 1990 16mm location insert, telecined on Rank Cintel

| Stage | Setting | Value | Basis |
|---|---|---|---|
| E | Stock | EXR 7248 100T day/interior (EI 64 with 85); EXR 7296 500T for night (new in 1990); 7292 320T still available | [Kodak chronology][kodakchron]; [Kodak 7248][k7248] |
| E | Lighting ratio | 2:1-3:1 | [Kodak 7248][k7248] |
| E | Grain | RMS < 5 (7248), amplitude at 576 lines stand-in | [Kodak 7248][k7248] |
| E | Negative gamma | 0.6 | stand-in |
| E | Cadence | 25 fps, 2:2 | [BBC ETD 15K][etd15k] |
| E | Weave / dirt | 0.25% of height (≈1.4 lines); white negative sparkle | [RP 105][rp105]; dirt stand-in |
| F | Machine | MK3C (4:2:2, 1987) or URSA (1989) | [Wikipedia: Cintel][cintel] |
| F | Processing | log → identity masking → reciprocal law (γ_n stand-in) → Tarif gain 0 dB / lift 0 → transfer lift 10% → 5.5 MHz | [BBC ETD 15K][etd15k]; [Baker & Bulford][trev268baker] |
| F | Grading | per-scene lift/gain/gamma | [ADAPT][adapt16] |
| G-I | Transfer tape | Betacam SP or 1" C, then edit into programme (2-3 generations) | [BVW-75][bvw75] |
| J-M | Off-air | as (a) or (b) by year | — |

### (d) UK channel via rural deflector (snow and ghosts)

| Stage | Setting | Value | Basis |
|---|---|---|---|
| A-I | Programme chain | normal UK studio/telecine chain for the chosen year | sections 3.A-3.I |
| J | Origin | BBC1, BBC2, UTV or Channel 4 from Northern Ireland transmitters | [Irish Times 1997][irishtimes] |
| K | Hop 1 (weak pick-up on high ground) | weighted S/N 32 dB, echo 1: 2 µs at −10 dB | stand-ins |
| K | Hop 2 (re-transmission to houses) | weighted S/N 38 dB, echo 2: 0.5 µs at −14 dB; occasional outage | stand-ins; "signal quality fluctuated, and outages occurred" ([Irish Times][irishtimes]) |
| K | Impulse interference | black specks, low rate | negative modulation ([BT.470-6][bt470]); rate stand-in |
| L-M | Household | as (a) | — |
| Label | Picture grade | about 2-3 ("annoying" to "slightly annoying") | [BT.500-5][bt500] scale; dB mapping stand-in until BT.654 is read |

### (e) Off-air VHS LP recording played back

| Stage | Setting | Value | Basis |
|---|---|---|---|
| Input | Off-air chain | look (a) or (b) through stage K | — |
| N | Speed | LP, 1.17 cm/s (half of 2.339) | [Beeching][beeching]; LP implied by [Wikipedia: VHS][wiki-vhs] |
| N | FM / emphasis | 3.8/4.8 MHz; shelf τ 1.3 µs ×5; white/dark clip on; LP non-linear de-emph 0.1/0.12 | [JVC][jvc39]; [vhs-decode][vhsd-vhs] (L for non-linear) |
| N | Luma LPF | 2.67 MHz (LP stand-in from 3.38 MHz SP) | [Beeching][beeching]; ratio from [ntsc-rs][ntscrs-std] |
| N | Chroma | colour-under 626.953 kHz; U/V LPF 0.35 MHz; vertical chroma blend; chroma delay 4.7 px | [JVC][jvc40]; [Wikipedia: VHS][wiki-vhs]; delay [NTSC] stand-in |
| N | Noise | luma σ for 41 dB minus LP penalty (stand-in 3 dB), cored; horizontally streaked chroma noise | [Wikipedia: VHS][wiki-vhs]; [Hi-Fi Choice 23][hfc23] |
| N | Head switch / tracking | bottom 6-8 lines per field shifted; tracking band 14 lines, low intensity | [Beeching][beeching]; [ntsc-rs][ntscrs-std] |
| N | Timebase | jitter 100 ns; PAL saturation flicker | [EP0289046A2][ep0289046]; [Hi-Fi Choice 23][hfc23] |
| N | Dropouts | 1-line DOC repeat, rate stand-in | [Beeching][beeching] |
| L-M | Playback | VCR into TV via SCART composite (or via RF modulator: one more RF/IF pass, L) | [TDA8362][tda8362] |

---

## 6. Run Log format (JSON)

Every render writes one `*.runlog.json` beside the output. It must carry everything needed to re-render bit-identically: the exact settings, **every random seed** (noise, grain, dropouts and weave all depend on them), the spec-table version, and the source IDs behind each value.

```json
{
  "schema": "studiocg.tvchain.runlog/1",
  "render_id": "2026-11-30T23:59:12Z-7f3a",
  "app": { "name": "StudioCG TV Chain", "version": "0.3.0", "git_commit": "abc1234", "build": "win-x64-portable" },
  "spec_table": { "file": "docs/tv-chain-spec.json", "sha256": "…", "report": "1985 to 1995 TV image chain.md" },
  "era": { "year": 1995, "enforced": true, "out_of_era_overrides": [] },
  "look": { "id": "a_1995_sitcom_rte_vhf_21in", "derived_from": null },
  "input": {
    "path": "captures/pub_interior_take3.exr", "sha256": "…", "frames": 250, "fps": 50,
    "encoding": "linear_scene_exr", "resolution": [1920, 1080], "framing": "4:3_centre_crop"
  },
  "seeds": { "master": 918273, "per_stage": { "C.noise": 1, "K.noise": 2, "N.dropout": 3 } },
  "internal_rates": { "component_hz": 13500000, "composite_hz": 17734475 },
  "chain": [
    {
      "stage": "D", "name": "camera_processing", "enabled": true,
      "params": {
        "gamma":       { "value": 0.45, "unit": "", "conf": "M", "stand_in": false, "sources": ["robin2005"] },
        "knee_point":  { "value": 0.88, "unit": "of_white", "conf": "L", "stand_in": true,
                         "reason": "no 1985-95 factory knee found" , "sources": [] },
        "white_clip":  { "value": 1.03, "unit": "of_white", "conf": "M", "stand_in": false, "sources": ["whp034"] }
      }
    }
  ],
  "sources": {
    "robin2005": { "url": "https://www.tvtechnology.com/opinions/gamma-correction", "accessed": "2026-11-30" },
    "whp034": { "url": "https://tech-qual.ebu.ch/files/live/sites/tech/files/shared/other/WHP034-add05_thomson_ldk6000.pdf", "accessed": "2026-11-30" }
  },
  "output": { "path": "out/pub_interior_take3_a.png-seq", "sha256": "…", "format": "png16", "resolution": [720, 576], "par": "128/117" },
  "measurements": { "reference_frame": "refs/ft_s1e1_0412.png", "deltaE2000_mean": 4.1, "mtf50_cycles_per_px": 0.21 },
  "warnings": ["stage K S/N is a stand-in (BT.654 not obtained)"]
}
```

Three rules make the log trustworthy. First, a parameter is written in full (value, unit, confidence, stand-in flag, sources) even when it is left at its default, so later changes to defaults cannot silently alter old renders. Second, `out_of_era_overrides` records any option the user forced outside its availability window. Third, the spec table is hashed, because a corrected source value must change the hash.

---

## 7. Preview and viewing options

| Option | What it shows | Why it matters |
|---|---|---|
| A/B split and wipe (vertical, horizontal, diagonal, draggable) | input vs output, or any two stages | judge each stage's contribution |
| Per-stage bypass and solo | toggle any of stages A-N | isolate an artefact (for example, whether cross-colour came from the house encode or the receiver) |
| Stage tap | view the signal after any stage | debugging and teaching |
| Waveform monitor (line select, parade, composite incl. sync/burst) | levels in mV / % | check 0-100% picture, −43% sync, 133% peaks, 10% telecine lift |
| Vectorscope with PAL ±V switch and burst targets | chroma phase and saturation | check legal gamut and saturation loss from phase error |
| Histogram (Y', R'G'B') | tonal distribution | knee, clip and lift behaviour |
| Field-by-field view and field step | odd/even fields separately at 50 Hz | lag, comet tails, film 2:2 cadence, interlace twitter |
| 1:1 sample view (720 × 576 with PAR toggle 128/117 vs square) | true raster | judge filter and quantisation artefacts |
| CRT at viewing distance | simulated angular size for 4-9 H | what a viewer actually saw (fine dot crawl mostly invisible at 8-9 H) |
| 4:3, 14:9 and 16:9 letterbox framing; PALplus 432-line letterbox | framing guides | period aspect handling ([PALplus][wiki-palplus]) |
| Safe-area overlays | action/title safe | values not sourced in the notes: user-set until BBC/EBU figures are found |
| Reference-frame side-by-side with measured differences | ΔE, MTF from edges, noise σ in flat areas, black/white levels | "match by measurement, not interpretation" (CLAUDE.md rule 4) |
| Spectrum/line FFT view | luma and chroma bandwidth per line | verify the 5.5 / 1.3 / 3.38 MHz filter numbers directly |
| Source tooltip on every control | value, units, source link, H/M/L, stand-in flag | keeps the provenance visible while tweaking |

One design note follows from CLAUDE.md. StudioCG's existing rule bans certain trademarks in the app's UI. The same caution suggests generic labels in this tool ("flying-spot telecine", "½-inch component cassette", "consumer ½-inch VCR"), with the real machine names kept in the docs and run logs.

---

## 8. Potential extras (non-exhaustive)

| Extra | What it is | Period basis |
|---|---|---|
| Test card generator | card pattern at 720 × 576 for line-up and as game props | design from your own reference; avoid copying a trademarked card exactly |
| Colour bars | 100/0/100/0 and 100/0/75/0 PAL bars | levels in [EBU N10][n10]; peaks derived from [BT.470-6][bt470] |
| PLUGE and contrast signals | monitor line-up | CCIR Rec. 814/815 per [EBU Tech 3273][tech3273] |
| Ident and caption overlay | StudioCG D-8800 captions keyed into the chain at stage G | StudioCG's own CG mode |
| Teletext/Aertel page renderer and VBI lines | teletext pages for game screens | line allocation **not verified** ([System I notes gap][wiki-sysi]) |
| Timecode burn-in | VITC/LTC-style window | — |
| Tape dropouts and creases | stress cases beyond the defaults | [Beeching][beeching]; [Doom9][doom9] |
| Standards conversion (525/60 → 625/50) | imported US programmes with judder and field blending | [SMPTE J. 1993][smpte1993mc] |
| Film-to-tape conversions (2:2) and 24 fps speed-up | movies on TV | [BR.265-8][br265] |
| PALplus/WSS letterbox mode | 432 lines with near-black helper bars | [Wikipedia: PALplus][wiki-palplus] |
| NICAM/FM sound carrier beat patterns | 6.0 and 6.55 MHz patterning on poorly trapped sets | [BT.470-6][bt470]; level stand-in |
| Sporadic-E / co-channel interference on Band I VHF | summer interference patterns | inference only (no period source) |
| LUT export (.cube) | colour and tone only (gamma, knee, matrix, saturation, telecine curve, CRT gamma and primaries) | spatial, temporal and noise effects cannot live in a LUT; say so in the export dialog |
| Batch processing and watch folder | render a folder of game captures with one look | — |
| Reference-frame measurement tool | measure noise σ, MTF50, black/white levels, ΔE on a reference still | supports section 9 gap-closing |
| Look-to-Unity real-time port | export a simplified parameter set the Unity "Broadcast" feature reads, plus a test video for side-by-side matching | match the Unity knee, chroma and VHS settings to section 3.N |
| Spec-table editor | edit `tv-chain-spec.json` in a plain table, with sources | CLAUDE.md "settings in UI or a plain settings file" |
| Ghost-cancel / aerial alignment toy | interactive aerial pointing that changes echo and S/N | stand-in physics only |
| Closedown / start-up sequence builder | tone, clock, card and caption sequences | ties into the game's UI theme |
| Grain and noise plate export | 25/50 fps noise plates for compositing in Unity | derived from the stage noise models |
| Field-strength to picture-grade calculator | once BT.417/BT.654 are obtained | gap (section 9) |

---

## 9. Gaps and how to close them

| Gap | Document or action to obtain | Where (lead) | Closes |
|---|---|---|---|
| Camera knee, clip, detail frequency and coring, gamma, flare for 1985-95 cameras | Sony BVP-370/375 and BVP-50/70/7 maintenance manuals; Thomson TTV 1531/1542 manuals; Ikegami HK-323/355; Philips LDK 6/9/91; Link 125 manuals (held at the Science Museum) | eBay/manual sellers; [SMG Link 125 manuals][smglink125]; [SMG Mk IX][smgmk9] | 3.D stand-ins |
| BBC matrix coefficients and camera colorimetry requirements | the main EBU/BBC WHP034 document; EBU Tech 3237 + Supplement 1; EBU Technical Review 257 tutorial (1993) | [EBU Tech 3237][tech3237]; [EBU TR 257][trev257] | 3.D matrix and gamma |
| Tube lag with bias light; Saticon data | Philips T10 1985 (bias pages, read by eye); Mullard 1987 Plumbicon book; Hitachi Saticon H8397A (1977) datasheet; SMPTE lag papers | [Philips T10][t10]; [Saticon][saticon]; [SMPTE conference][smpte-lag] | 3.C lag model |
| Hitachi SK-F710 type (tube or CCD) and London Studios VT format in 1995 | tvstudiohistory editors; a Hitachi 1989-91 brochure; ex-LWT engineers | [tvstudiohistory: London Studios][tsh-lwt] | look (a) |
| Father Ted recording format and location format | *Small, Far Away* (Channel 4, 2011); Linehan's *Tough Crowd*; DVD commentaries; Hat Trick/BFI technical credits | [TV Forum thread][tvforum] | look (a) |
| RTÉ Montrose cameras, VT formats, digital dates, NICAM date | RTÉ Archives technology category; RTÉ Guide; Irish TV engineering heritage groups | [RTÉ Archives][rte-beta]; [RTÉ 1985 clip][rte-1985] | look (b), era lock |
| Telecine specs (URSA/Mk III resolution, S/N, afterglow, aperture correction; masking coefficients) | Rank Cintel URSA and Mk III brochures and manuals; SMPTE "FDL 60" paper (93/3); BBC R&D telecine reports | [BBC Eng Inf 10][enginf10]; BBC R&D archive | 3.F |
| Film stock curves (gamma, D-min, MTF, RMS) | period Kodak H-1 sheets for 7291/7292/7248/7296/7293; digitise the curves (WebPlotDigitizer) | [Kodak 7248][k7248]; [Kodak 5245][k5245] | 3.E |
| Rec. 601 filter template pairs | read Figs. 3-5 of BT.601-5 by eye | [BT.601-5][bt601] | 3.G |
| Picture grade vs S/N and echo | **ITU-R BT.654 (CCIR Rec. 654, 1986)**, read by hand; BT.417 field strengths | [BT.654-0][bt654] | 3.J |
| Rural multipath statistics | BBC R&D reports on UHF ghosting (1992 study lead) | BBC R&D publications | 3.J echoes |
| Domestic trap width, chroma band-pass, luma delay | TDA8361/8362 full datasheets; Ferguson TX90/ICC5, Philips G11/K30/K40, Grundig CUC service manuals; *Television* magazine 1985-1989 | [TDA8361][tda8361]; [Television 1989-01][tv1989]; [Television Servicing 1986-02][tvs1986] | 3.K |
| Consumer CRT gamma, white point, pitch of 20-26" tubes, overscan, safe areas | Philips T08 1986 (read tube pages by eye); BBC/EBU safe-area documents; Poynton | [Philips T08][t08] | 3.L |
| Per-generation tape loss | Sony Betacam SP multi-generation brochures; IBA Technical Reviews; BBC R&D reports | BBC R&D publications | 3.I |
| PAL VHS LP S/N, TVL, chroma delay, overshoot | PAL VHS service manuals (JVC HR-D565, HR-S10EG full); IEC 774-1; *What Video?* / *Which?* tests | [JVC][jvc39]; worldradiohistory UK magazines | 3.M |
| ITC/IBA and BBC technical delivery limits (gamut, clip) | ITC Technical Performance Code; IBA Code of Practice | archive libraries | 3.H legaliser |
| Graphics/DVE internals (A53-D, Mirage, Grass Valley 300) | *Broadcast Management/Engineering* Feb 1990; *TV Technology* Feb 1995 | [BME 1990-02][bme1990] | 3.G |
| Transform PAL / BBC decoder history | BBC Engineering 104; PALcolour; Jim Easterbrook's docs | [BBC Engineering 104][bbceng104]; [PALcolour][palcolour] | restoration-mode decoder |
| Lighting numbers (Millerson, BBC monographs) | BBC Monograph 32; BBC Engineering 81 | [Monograph 32][bbcmono32]; [BBC Engineering 81][bbceng81] | 3.A |

**What the owner could supply.** Off-air VHS tapes or DVD/Blu-ray frames of Father Ted and RTÉ programmes from 1985-95 would give real reference frames for the measurement tool. Photographs of any surviving period TV's rating plate would identify its chassis and tube, and so the service manual to read. A macro photograph of a lit CRT screen would show the mask pitch, while a photograph of a grey-scale displayed on it, taken with a colour checker in frame, would show phosphor colours and gamma. Any second-hand camera or VCR manual from a car-boot sale would also help. MolkeFKIC's photographic kit makes him unusually well placed to collect the measured display data the literature lacks.

---

## 10. Sources

**Implementation references and licences.**

| Project | Use | Licence (as recorded in the notes) |
|---|---|---|
| ntsc-rs ([repo][ntscrs]) | effect synthesiser; NTSC-tuned VHS defects | core: MIT / ISC / Apache-2.0; `crates/gui`: GPL-3.0 |
| ntscQT ([code][ntscqt]) | effect synthesiser, NTSC | Apache-2.0 |
| vhs-decode ([repo][vhsd]) | RF decoder; spec-derived tape constants | GPL-3.0 (reference reading only unless GPL is acceptable) |
| ld-decode / ld-chroma-decoder / ld-chroma-encoder ([docs][lddocs]; [encoder][ldenc]) | PAL2D/Transform decoders, PAL encoder | wiki text CC BY-SA 4.0 ([wiki][ldwiki]); **code licence not recorded in the notes: check before use** |
| Cathode-Retro ([repo][cathode]) | CRT mask/scanline/curvature model | **not stated** in the source read ([Hackaday][hackaday-cr]) |
| libretro pal-r57shell ([shader][r57]) | PAL shader | **not verified** |
| PALcolour ([mirror][palcolour]) | Transform PAL decoder | **not verified** |

**Full source list (key → URL).**

| Key | Source | URL |
|---|---|---|
| bt470 | ITU-R BT.470-6 (1998) | https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.470-6-199811-S!!PDF-E.pdf |
| bt601 | ITU-R BT.601-5 (1995) | https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.601-5-199510-S!!PDF-E.pdf |
| bt500 | ITU-R BT.500-5 (1992) | https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.500-5-199209-S!!PDF-E.pdf |
| bt654 | ITU-R BT.654-0 (1986), Word | https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.654-0-198607-W!!MSW-E.doc |
| br265 | ITU-R BR.265-8 | https://itu.int/dms_pubrec/itu-r/rec/br/R-REC-BR.265-8-199710-S!!PDF-E.pdf |
| tech3273 | EBU Tech 3273 (1993) | https://tech.ebu.ch/files/live/sites/tech/files/shared/tech/tech3273.pdf |
| tech3213 | EBU Tech 3213 (1975) | https://tech.ebu.ch/publications/tech3213 |
| tech3237 | EBU Tech 3237 | https://tech-qual.ebu.ch/publications/tech3237 |
| n10 | EBU Tech N10 (1985/1989) | https://www.tech.ebu.ch/files/live/sites/tech/files/shared/n/n010.pdf |
| i32 | EBU I32-1997 Super 16 | https://tech.ebu.ch/files/live/sites/tech/files/shared/i/i032.pdf |
| trev268baker | Baker & Bulford, EBU TR 268 (1996) | https://tech.ebu.ch/files/live/sites/tech/files/shared/techreview/trev_268-baker.pdf |
| trev268daubney | Daubney (Channel Four), EBU TR 268 (1996) | https://tech.ebu.ch/files/live/sites/tech/files/shared/techreview/trev_268-daubney.pdf |
| trev257 | EBU TR 257 tutorial (1993) | https://tech.ebu.ch/files/live/sites/tech/files/shared/techreview/trev_257-tutorial.pdf |
| whp034 | Roberts, WHP034 Add. 5, LDK 6000 (2002) | https://tech-qual.ebu.ch/files/live/sites/tech/files/shared/other/WHP034-add05_thomson_ldk6000.pdf |
| roberts2006 | Roberts, "Colour control in the camera" (2006) | https://tvtechnology.com/miscellaneous/colour-control-in-the-camera |
| robin2005 | Robin, "Gamma correction" (2005) | https://www.tvtechnology.com/opinions/gamma-correction |
| sony1993 | Sony Professional catalogue 1993 | https://worldradiohistory.com/Archive-Catalogs/Miscellaneous-Manufacturers/Sony-Professional-1993.pdf |
| bvp950 | Sony BVP-950 operation manual | https://manualmachine.com/sony/bvp950/20274944-operation-manual |
| valvo1988 | Valvo Plumbicon databook (1988) | https://frank.pocnet.net/other/Valvo/Valvo_Plum_1988_1.pdf |
| t10 | Philips Electron Tubes T10 (1985) | https://frank.pocnet.net/other/Philips/elcoma/Philips_ElectronTubes_T10_1985_MP.pdf |
| xq1271 | Philips XQ1271 vidicon datasheet | https://lampes-et-tubes.info/ct/XQ1271.pdf |
| saticon | Hitachi Saticon H8397A (1977) | https://frank.yueksel.org/other/Hitachi/Hitachi_Saticon_H8397A_1977.pdf |
| smpte-lag | SMPTE lag papers (conference) | https://journal.smpte.org/conferences/Television%20Technology%20in%20the%2080s:%2015th%20Annual%20SMPTE%20Television%20Conference/15/ |
| tsh-lwt | tvstudiohistory: The London Studios | https://tvstudiohistory.co.uk/itv-studios-in-london/the-london-studios/ |
| tsh-potted | tvstudiohistory: potted history of colour cameras | https://tvstudiohistory.co.uk/?p=2891 |
| smg1542 | Science Museum Group: Thomson-CSF 1542 | https://collection.sciencemuseumgroup.org.uk/objects/co8356230/thomson-csf-1542-camera-head-1990 |
| smgmk9 | Science Museum Group: Marconi Mk IX | https://collection.sciencemuseumgroup.org.uk/objects/co8356219/marconi-mk-ix-camera-head-camera-head |
| smglink125 | Science Museum Group: Link 125 manuals | https://collection.sciencemuseumgroup.org.uk/objects/co8356246/link-125-manuals-extender-boards-link-125-manuals-extender-boards |
| pm-link | pebblemill.org: Link 125 | https://pebblemill.org/tag/matthew-skill |
| pm-cams | pebblemill.org: The Cameras | https://www.pebblemill.org/?p=8143 |
| strand | Strand, "Lighting for Television" | https://www.theatrecrafts.com/archive/documents/lighting_for_television.pdf |
| bbcmono32 | BBC Monograph 32 | https://worldradiohistory.com/UK/BBC/BBC-Technical/BBC-Monograph/bbc-monograph-32-OCR.pdf |
| bbceng81 | BBC Engineering 81 | https://www.worldradiohistory.com/UK/BBC/BBC-Technical/BBC-Engineering/bbc-engineering-81-OCR.pdf |
| bbceng104 | BBC Engineering 104 | https://worldradiohistory.com/UK/BBC/BBC-Technical/BBC-Engineering/bbc-engineering-104-OCR.pdf |
| kodakchron | Kodak chronology of film | https://www.kodak.com/en/motion/page/chronology-of-film/ |
| k7248 | Kodak 7248/5248 data sheet | https://juneleung.github.io/filmdoc/Kodak/CrNeg/5248.pdf |
| k5245 | Kodak 5245 data sheet | https://juneleung.github.io/filmdoc/Kodak/CrNeg/5245.pdf |
| etd15k | BBC ETD Info Sheet 15K (1971) | https://www.bbceng.info/additions/2016/ETD_Info_Sheet_15K_Colour%20Film%20And%20Colour%20Telecines..pdf |
| enginf10 | BBC Eng Inf No. 10 (1982) | https://www.bbceng.info/Eng_Inf/eng-inf-files/EngInf10.pdf |
| cintel | Wikipedia: Cintel | https://en.wikipedia.org/wiki/Cintel |
| fdl60 | FDL60 article | https://www.wikiwand.com/en/articles/FDL60 |
| adapt16 | ADAPT: 16mm telecine | https://www.adapttvhistory.org.uk/16mm/telecine/ |
| rp105 | SMPTE RP 105-2003 | https://pub.smpte.org/doc/rp105/20031020-pub/rp0105-2003_stable2016.pdf |
| us4823204 | US4823204A weave correction | https://patents.google.com/patent/US4823204A/en |
| abekas | Abekas A60/A64 interface manual (1987) | https://archive.decromancer.ca/bitsavers.org/pdf/abekas/Abekas_A60_A64_Digital_Disk_Recorder_Preliminary_Interface_Manual_Aug87.pdf |
| xpt | xpt DVD authoring guide (PAR) | https://xpt.sourceforge.net/techdocs/media/video/dvd/dvd04-DVDAuthoringSpecwise/ar01s02.html |
| d2 | Wikipedia: D-2 | https://en.wikipedia.org/wiki/D-2_(video) |
| smpte1993mc | SMPTE J. 102(9) 1993 motion compensation | https://journal.smpte.org/periodicals/SMPTE%20Journal/102/9/6/ |
| us4862267 | US4862267 | https://patents.google.com/patent/US4862267 |
| jvc39 / jvc40 | JVC HR-S10EG service manual pp. 39-40 | https://www.manualslib.com/manual/3374364/Jvc-Hr-S10eg.html?page=39 |
| beeching | Beeching, Domestic Videocassette Recorders (1985) | https://worldradiohistory.com/BOOKSHELF-ARH/Servicing/Domestic-Videocassette-Recorders-Steve-Beeching.pdf |
| wiki-vhs | Wikipedia: VHS | https://en.wikipedia.org/wiki/VHS |
| vu | videouniversity: recording formats | https://www.videouniversity.com/articles/video-recording-formats/ |
| hfc23 | Hi-Fi Choice No. 23 (1981) | https://worldradiohistory.com/UK/Hi-Fi-Choice/1975-1982/Hi-Fi%20Choice%20Iss.%20023%20Video%201981.pdf |
| vhsdwiki | vhs-decode wiki: format list | https://github.com/oyvindln/vhs-decode/wiki/Tape-Format-Support-List |
| nfsa | NFSA videotape formats | https://www.nfsa.gov.au/preservation/preservation-glossary/videotape-formats |
| umatic | U-matic format (palsite) | https://umatic.palsite.com/format.html |
| bvu800 | BVU-800 spec | https://umatic.palsite.com/bvu800spec.shtml |
| bvw75 | BVW-75 spec | https://betacam.palsite.com/bvw75spec.shtml |
| betafmt | Betacam format (palsite) | https://betacam.palsite.com/format.html |
| wiki-betacam | Wikipedia: Betacam | https://en.wikipedia.org/wiki/Betacam |
| rte-ent | RTÉ Archives: ENG | https://www.rte.ie/archives/exhibitions/681-history-of-rte/706-rte-1980s/139384-electronic-news-gathering |
| rte-beta | RTÉ Archives: Betacam | https://www.rte.ie/archives/category/archives/2023/0117/1349174-betacam-videocassette/ |
| rte-1985 | RTÉ Archives: video replaces film 1985 | https://www.rte.ie/archives/2013/0326/378434-video-replaces-film-1985 |
| doom9 | Doom9 forum: Type C | http://forum.doom9.org/archive/index.php/t-171336.html |
| dvinfo | DVinfo: DV vs Betacam SP | https://www.dvinfo.net/pages/dv-beta.htm |
| videomaker | Videomaker: generations | https://www.videomaker.com/article/f6/7113-clean-copies-one-generation-to-the-next/ |
| vhsd-vhs | vhs-decode vhs.py | https://github.com/oyvindln/vhs-decode/blob/vhs_decode/vhsdecode/format_defs/vhs.py |
| vhsd-typec | vhs-decode typec.py | https://github.com/oyvindln/vhs-decode/blob/vhs_decode/vhsdecode/format_defs/typec.py |
| vhsd | vhs-decode repo | https://github.com/oyvindln/vhs-decode |
| ntscrs | ntsc-rs repo | https://github.com/valadaptive/ntsc-rs |
| ntscrs-std | ntsc-rs standard.rs | https://github.com/valadaptive/ntsc-rs/blob/main/crates/ntscrs/src/settings/standard.rs |
| ntscrs-ntsc | ntsc-rs ntsc.rs | https://github.com/valadaptive/ntsc-rs/blob/main/crates/ntscrs/src/ntsc.rs |
| ntscqt | ntscQT ntsc.py | https://github.com/JargeZ/ntscqt/blob/master/app/ntsc.py |
| ep0289046 | EP0289046A2 jitter detector | https://patents.google.com/patent/EP0289046A2/en |
| lddocs | ld-chroma-decoder docs | https://happycube.github.io/ld-decode-docs/Tools/ld-chroma-decoder.html |
| ldwiki | ld-decode wiki | https://github.com/happycube/ld-decode/wiki/ld-chroma-decoder |
| ldenc | ld-chroma-encoder wiki | https://github.com/happycube/ld-decode/wiki/ld-chroma-encoder |
| palcolour | PALcolour mirror | https://www.github.com/techmindorg/PALcolour |
| r57 | libretro pal-r57shell | https://github.com/libretro/glsl-shaders/blob/master/pal/shaders/pal-r57shell.glsl |
| cathode | Cathode-Retro | https://github.com/DeadlyRedCube/Cathode-Retro |
| hackaday-cr | Hackaday on Cathode-Retro (2023) | https://hackaday.com/2023/11/18/bringing-back-the-crt-tv-experience-in-software |
| wiki-sysi | Wikipedia: CCIR System I | https://en.wikipedia.org/wiki/CCIR_System_I |
| wiki-nicam | Wikipedia: NICAM | https://en.wikipedia.org/wiki/NICAM |
| maghera | Wikipedia: Maghera transmission site | https://en.wikipedia.org/wiki/Maghera_transmission_site |
| irishtimes | Irish Times (1997), four TV systems | https://www.irishtimes.com/news/how-four-tv-systems-put-you-in-the-picture-1.62722 |
| dail1991 / dail1994 | Dáil debates on deflectors | https://www.oireachtas.ie/en/debates/debate/dail/1991-11-05/27/ ; https://www.oireachtas.ie/en/debates/debate/dail/1994-10-25/20 |
| wiki-pals / wiki-hanover | Wikipedia: PAL-S; Hanover bars | https://en.wikipedia.org/wiki/PAL-S ; https://en.wikipedia.org/wiki/Hanover_bars |
| tda4661 | Philips TDA4661 datasheet (1994) | https://www.cieri.net/Documenti/Data%20Sheets/Radio%20and%20Video%20ICs/TDA4661%20(Philips).pdf |
| tda3565 | TDA3565 datasheet (1986) | https://datasheetspdf.com/datasheet/TDA3565.html |
| tda8362 / tda8361 | Philips TDA8362 / TDA8361 datasheets (1994) | https://manualmachine.com/philips/tda8362/4457842-datasheet ; https://manualmachine.com/datasheet/tda8361n3/4457845-datasheet-philips |
| matsui | Matsui 1410R service manual p. 28 | https://www.manualslib.com/manual/957863/Matsui-1410r.html?page=28 |
| t08 | Philips 1986 T08 colour tube data book | https://ftp.mirrorservice.org/sites/www.bitsavers.org/components/philips/_dataBooks/1986_T08_Philips_Colour_TV_Picture_Tubes_and_Colour_Data_Graphic_Display_Tube_Assemblies.pdf |
| wiki-ag | Wikipedia: Aperture grille | https://en.wikipedia.org/wiki/Aperture_grille |
| repairfaq | repairfaq CRT notes | https://repairfaq.org/samnew/tvfaq/tvccrtssa.htm |
| wiki-flicker | Wikipedia: Flicker-free | https://en.wikipedia.org/wiki/Flicker-free |
| grundig1990 | Obsolete Telly Museum: Grundig M70-580 IDTV | https://obsoletetellyemuseum.blogspot.com/2022/06/grundig-m70-580-idtv-year-1990.html |
| wiki-palplus | Wikipedia: PALplus | https://en.wikipedia.org/wiki/PALplus |
| wiki-ft | Wikipedia: Father Ted | https://en.wikipedia.org/wiki/Father_Ted |
| tvforum | TV Forum: old sitcoms and film | https://www.tvforum.co.uk/tvhome/old-sitcoms-did-use-film-31767 |
| tv1989 / tvs1986 | *Television* 1989-01; *Television Servicing* 1986-02 | https://www.worldradiohistory.com/UK/Practical-Television/80s/Television-1989-01.pdf ; https://worldradiohistory.com/UK/Practical-Television/80s/Television-Servicing-UK-1986-02.pdf |
| bme1990 | Broadcast Management/Engineering Feb 1990 | https://www.worldradiohistory.com/Archive-All-BC-Engineering/BME/90s/BME-1990-02.pdf |

[bt470]: <https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.470-6-199811-S!!PDF-E.pdf>
[bt601]: <https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.601-5-199510-S!!PDF-E.pdf>
[bt500]: <https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.500-5-199209-S!!PDF-E.pdf>
[bt654]: <https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.654-0-198607-W!!MSW-E.doc>
[br265]: <https://itu.int/dms_pubrec/itu-r/rec/br/R-REC-BR.265-8-199710-S!!PDF-E.pdf>
[tech3273]: <https://tech.ebu.ch/files/live/sites/tech/files/shared/tech/tech3273.pdf>
[tech3213]: <https://tech.ebu.ch/publications/tech3213>
[tech3237]: <https://tech-qual.ebu.ch/publications/tech3237>
[n10]: <https://www.tech.ebu.ch/files/live/sites/tech/files/shared/n/n010.pdf>
[i32]: <https://tech.ebu.ch/files/live/sites/tech/files/shared/i/i032.pdf>
[trev268baker]: <https://tech.ebu.ch/files/live/sites/tech/files/shared/techreview/trev_268-baker.pdf>
[trev268daubney]: <https://tech.ebu.ch/files/live/sites/tech/files/shared/techreview/trev_268-daubney.pdf>
[trev257]: <https://tech.ebu.ch/files/live/sites/tech/files/shared/techreview/trev_257-tutorial.pdf>
[whp034]: <https://tech-qual.ebu.ch/files/live/sites/tech/files/shared/other/WHP034-add05_thomson_ldk6000.pdf>
[roberts2006]: <https://tvtechnology.com/miscellaneous/colour-control-in-the-camera>
[robin2005]: <https://www.tvtechnology.com/opinions/gamma-correction>
[sony1993]: <https://worldradiohistory.com/Archive-Catalogs/Miscellaneous-Manufacturers/Sony-Professional-1993.pdf>
[bvp950]: <https://manualmachine.com/sony/bvp950/20274944-operation-manual>
[valvo1988]: <https://frank.pocnet.net/other/Valvo/Valvo_Plum_1988_1.pdf>
[t10]: <https://frank.pocnet.net/other/Philips/elcoma/Philips_ElectronTubes_T10_1985_MP.pdf>
[xq1271]: <https://lampes-et-tubes.info/ct/XQ1271.pdf>
[saticon]: <https://frank.yueksel.org/other/Hitachi/Hitachi_Saticon_H8397A_1977.pdf>
[smpte-lag]: <https://journal.smpte.org/conferences/Television%20Technology%20in%20the%2080s:%2015th%20Annual%20SMPTE%20Television%20Conference/15/>
[tsh-lwt]: <https://tvstudiohistory.co.uk/itv-studios-in-london/the-london-studios/>
[tsh-potted]: <https://tvstudiohistory.co.uk/?p=2891>
[smg1542]: <https://collection.sciencemuseumgroup.org.uk/objects/co8356230/thomson-csf-1542-camera-head-1990>
[smgmk9]: <https://collection.sciencemuseumgroup.org.uk/objects/co8356219/marconi-mk-ix-camera-head-camera-head>
[smglink125]: <https://collection.sciencemuseumgroup.org.uk/objects/co8356246/link-125-manuals-extender-boards-link-125-manuals-extender-boards>
[pm-link]: <https://pebblemill.org/tag/matthew-skill>
[pm-cams]: <https://www.pebblemill.org/?p=8143>
[strand]: <https://www.theatrecrafts.com/archive/documents/lighting_for_television.pdf>
[bbcmono32]: <https://worldradiohistory.com/UK/BBC/BBC-Technical/BBC-Monograph/bbc-monograph-32-OCR.pdf>
[bbceng81]: <https://www.worldradiohistory.com/UK/BBC/BBC-Technical/BBC-Engineering/bbc-engineering-81-OCR.pdf>
[bbceng104]: <https://worldradiohistory.com/UK/BBC/BBC-Technical/BBC-Engineering/bbc-engineering-104-OCR.pdf>
[kodakchron]: <https://www.kodak.com/en/motion/page/chronology-of-film/>
[k7248]: <https://juneleung.github.io/filmdoc/Kodak/CrNeg/5248.pdf>
[k5245]: <https://juneleung.github.io/filmdoc/Kodak/CrNeg/5245.pdf>
[etd15k]: <https://www.bbceng.info/additions/2016/ETD_Info_Sheet_15K_Colour%20Film%20And%20Colour%20Telecines..pdf>
[enginf10]: <https://www.bbceng.info/Eng_Inf/eng-inf-files/EngInf10.pdf>
[cintel]: <https://en.wikipedia.org/wiki/Cintel>
[fdl60]: <https://www.wikiwand.com/en/articles/FDL60>
[adapt16]: <https://www.adapttvhistory.org.uk/16mm/telecine/>
[rp105]: <https://pub.smpte.org/doc/rp105/20031020-pub/rp0105-2003_stable2016.pdf>
[us4823204]: <https://patents.google.com/patent/US4823204A/en>
[abekas]: <https://archive.decromancer.ca/bitsavers.org/pdf/abekas/Abekas_A60_A64_Digital_Disk_Recorder_Preliminary_Interface_Manual_Aug87.pdf>
[xpt]: <https://xpt.sourceforge.net/techdocs/media/video/dvd/dvd04-DVDAuthoringSpecwise/ar01s02.html>
[d2]: <https://en.wikipedia.org/wiki/D-2_(video)>
[smpte1993mc]: <https://journal.smpte.org/periodicals/SMPTE%20Journal/102/9/6/>
[us4862267]: <https://patents.google.com/patent/US4862267>
[jvc39]: <https://www.manualslib.com/manual/3374364/Jvc-Hr-S10eg.html?page=39>
[jvc40]: <https://www.manualslib.com/manual/3374364/Jvc-Hr-S10eg.html?page=40>
[beeching]: <https://worldradiohistory.com/BOOKSHELF-ARH/Servicing/Domestic-Videocassette-Recorders-Steve-Beeching.pdf>
[wiki-vhs]: <https://en.wikipedia.org/wiki/VHS>
[vu]: <https://www.videouniversity.com/articles/video-recording-formats/>
[hfc23]: <https://worldradiohistory.com/UK/Hi-Fi-Choice/1975-1982/Hi-Fi%20Choice%20Iss.%20023%20Video%201981.pdf>
[vhsdwiki]: <https://github.com/oyvindln/vhs-decode/wiki/Tape-Format-Support-List>
[nfsa]: <https://www.nfsa.gov.au/preservation/preservation-glossary/videotape-formats>
[umatic]: <https://umatic.palsite.com/format.html>
[bvu800]: <https://umatic.palsite.com/bvu800spec.shtml>
[bvw75]: <https://betacam.palsite.com/bvw75spec.shtml>
[betafmt]: <https://betacam.palsite.com/format.html>
[wiki-betacam]: <https://en.wikipedia.org/wiki/Betacam>
[rte-ent]: <https://www.rte.ie/archives/exhibitions/681-history-of-rte/706-rte-1980s/139384-electronic-news-gathering>
[rte-beta]: <https://www.rte.ie/archives/category/archives/2023/0117/1349174-betacam-videocassette/>
[rte-1985]: <https://www.rte.ie/archives/2013/0326/378434-video-replaces-film-1985>
[doom9]: <http://forum.doom9.org/archive/index.php/t-171336.html>
[dvinfo]: <https://www.dvinfo.net/pages/dv-beta.htm>
[videomaker]: <https://www.videomaker.com/article/f6/7113-clean-copies-one-generation-to-the-next/>
[vhsd-vhs]: <https://github.com/oyvindln/vhs-decode/blob/vhs_decode/vhsdecode/format_defs/vhs.py>
[vhsd-typec]: <https://github.com/oyvindln/vhs-decode/blob/vhs_decode/vhsdecode/format_defs/typec.py>
[vhsd]: <https://github.com/oyvindln/vhs-decode>
[ntscrs]: <https://github.com/valadaptive/ntsc-rs>
[ntscrs-std]: <https://github.com/valadaptive/ntsc-rs/blob/main/crates/ntscrs/src/settings/standard.rs>
[ntscrs-ntsc]: <https://github.com/valadaptive/ntsc-rs/blob/main/crates/ntscrs/src/ntsc.rs>
[ntscqt]: <https://github.com/JargeZ/ntscqt/blob/master/app/ntsc.py>
[ep0289046]: <https://patents.google.com/patent/EP0289046A2/en>
[lddocs]: <https://happycube.github.io/ld-decode-docs/Tools/ld-chroma-decoder.html>
[ldwiki]: <https://github.com/happycube/ld-decode/wiki/ld-chroma-decoder>
[ldenc]: <https://github.com/happycube/ld-decode/wiki/ld-chroma-encoder>
[palcolour]: <https://www.github.com/techmindorg/PALcolour>
[r57]: <https://github.com/libretro/glsl-shaders/blob/master/pal/shaders/pal-r57shell.glsl>
[cathode]: <https://github.com/DeadlyRedCube/Cathode-Retro>
[hackaday-cr]: <https://hackaday.com/2023/11/18/bringing-back-the-crt-tv-experience-in-software>
[wiki-sysi]: <https://en.wikipedia.org/wiki/CCIR_System_I>
[wiki-nicam]: <https://en.wikipedia.org/wiki/NICAM>
[maghera]: <https://en.wikipedia.org/wiki/Maghera_transmission_site>
[irishtimes]: <https://www.irishtimes.com/news/how-four-tv-systems-put-you-in-the-picture-1.62722>
[dail1991]: <https://www.oireachtas.ie/en/debates/debate/dail/1991-11-05/27/>
[dail1994]: <https://www.oireachtas.ie/en/debates/debate/dail/1994-10-25/20>
[wiki-pals]: <https://en.wikipedia.org/wiki/PAL-S>
[wiki-hanover]: <https://en.wikipedia.org/wiki/Hanover_bars>
[tda4661]: <https://www.cieri.net/Documenti/Data%20Sheets/Radio%20and%20Video%20ICs/TDA4661%20(Philips).pdf>
[tda3565]: <https://datasheetspdf.com/datasheet/TDA3565.html>
[tda8362]: <https://manualmachine.com/philips/tda8362/4457842-datasheet>
[tda8361]: <https://manualmachine.com/datasheet/tda8361n3/4457845-datasheet-philips>
[matsui]: <https://www.manualslib.com/manual/957863/Matsui-1410r.html?page=28>
[t08]: <https://ftp.mirrorservice.org/sites/www.bitsavers.org/components/philips/_dataBooks/1986_T08_Philips_Colour_TV_Picture_Tubes_and_Colour_Data_Graphic_Display_Tube_Assemblies.pdf>
[wiki-ag]: <https://en.wikipedia.org/wiki/Aperture_grille>
[repairfaq]: <https://repairfaq.org/samnew/tvfaq/tvccrtssa.htm>
[wiki-flicker]: <https://en.wikipedia.org/wiki/Flicker-free>
[grundig1990]: <https://obsoletetellyemuseum.blogspot.com/2022/06/grundig-m70-580-idtv-year-1990.html>
[wiki-palplus]: <https://en.wikipedia.org/wiki/PALplus>
[wiki-ft]: <https://en.wikipedia.org/wiki/Father_Ted>
[tvforum]: <https://www.tvforum.co.uk/tvhome/old-sitcoms-did-use-film-31767>
[tv1989]: <https://www.worldradiohistory.com/UK/Practical-Television/80s/Television-1989-01.pdf>
[tvs1986]: <https://worldradiohistory.com/UK/Practical-Television/80s/Television-Servicing-UK-1986-02.pdf>
[bme1990]: <https://www.worldradiohistory.com/Archive-All-BC-Engineering/BME/90s/BME-1990-02.pdf>
