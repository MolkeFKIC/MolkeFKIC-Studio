# TV Chain M3: the front of the chain (1 Dec 2026)

Stages A (lighting), B (lens), C (pickup: 3-tube or CCD camera), E (16mm film) and F (telecine), and Era lock. Code:
`src/chain/front.ts` (A, B, C, E, F), `src/chain/temporal.ts` (tube lag and comet tails), `src/chain/era.ts` (Era
lock), controls in `ui.ts`, sample looks in `presets.ts`. Every number is from `docs/tv-chain-spec.json`; stand-ins are
listed in each Run Log.

## Using it (MolkeFKIC)

1. **Year** (1985 to 1995) and **Era lock** (on). With the lock on, things that didn't exist that year are greyed out
   with their years in brackets, and moving the year swaps them for something that did (the status line says what).
2. **Video camera** or **16mm film**.
3. Camera: **A Lighting** (key lux, dimmer fader, white balance), **B Lens**, **C Camera pickup** (3 tubes or CCD),
   then D as before. Film: A, B, **E 16mm film** and **F Telecine** (D isn't used).
4. **Saved looks** lists the sample looks: a (1995 CCD sitcom, off air), b (1987 tube studio, off air), c (1990 16mm
   insert, off air). Pick one, then Save under your own name to keep a changed copy.
5. Tube lag and comet tails show on moving pictures, so in exports (a still is a steady picture, where lag changes
   nothing).

## What each stage does

| Stage | Model | Source |
|---|---|---|
| A key light | light x lux / 1500 | `A.key_illuminance` |
| A dimmer | output = (fader / 10)^2; lamp colour 3200 K full, 2950 K at fader 7, 2750 K at 25 % (interpolated on log output) | `A.lamp_colour_temperature`, `A.studio_illuminance_period` |
| A white balance | von Kries cast between the lamps' and the balance's black-body whites (Kim et al. 2002 Planckian fit), camera only | `A.camera_alignment_reference` |
| B lens | stand-in: cos^4 vignetting at 36 x 27°, 0.15 % lateral colour, corner softness; centre-softness fault | `B.*` (no period lens data) |
| C tube | target gamma 0.95; per-colour horizontal MTF (Gaussian through 5 MHz: R 35, G 40, B 50 %); blooming above 2 x white (16 x with highlight control, 1987+); registration (red / blue scanned 0.1 % bigger / smaller); head-amp noise 56 dB rising with frequency | `C.tube_*`, `C.comet_tail_threshold_no_act`, `C.dbc_highlight_handling` |
| C tube lag | decay y = (1-A)x + s, s <- r s + A(1-r)x per field; build-up one pole r_up. Unbiased per colour (G 0.157 / 0.861 ...); with bias light neutral, scaled to 3 % at 60 ms | `C.tube_decay_lag...`, `C.tube_build_up_lag...`, `C.tube_lag_biased` |
| C comet tails | excess over the threshold kept 0.8 per field (stand-in) | `C.comet_tail_threshold_no_act` |
| C CCD | field integration (two photosite rows per field line: the 450-line vertical resolution); smear FIT -140 / IT -105 dB; registration 0.05 %; white noise 62 dB x gain (0, 9, 18 dB) | `C.ccd_*` |
| E film | D = 0.6 log10 H (toe and shoulder not modelled); grain 7248 RMS 5 at 48 µm by Selwyn's law = 0.0156 density a sample; EI and 85 filter (or "stopped for the stock"); gate weave (random walk, 0.25 % of height); white dirt specks | `E.*` |
| F telecine | reciprocal law V = 10^(γn D), γn = 0.4 / 0.6, so V = H^0.4; master gain (-2 to +4 dB), lift, transfer lift 10 %; 5.5 MHz band limit; weave correction (1987+) and grain reducer (1983+) | `F.*` |

Telecines and film stocks are named generically in the app (no trademarks); the stock numbers are in this doc and the
tooltips' spec rows. Telecine types: flying-spot analogue (1975), 4:2:2 (1987, 1989), 4:4:4 (1993); CCD line array
(1979-1989, 1989, 1993).

## Era lock

The windows in `era.ts` come from the spec's `era.windows` (report section 4): tube cameras to 1995, CCD studio cameras
from 1990 (BBC TC1, Christmas 1990), each 16mm stock's years, each telecine type's years, tube highlight control 1987,
weave correction 1987, grain reducer 1983. With the lock off anything can be picked, and the Run Log's `era.outOfEra`
lists what didn't belong to the year.

## Measured (npm run test:chain, 62 of 62 on 1 Dec)

Lamp colour at fader 7 / 5 / 10 = 2950 / 2750 / 3200 K; no cast when lamps match the balance; tube MTF at 5 MHz R 0.351,
G 0.401, B 0.500; unbiased lag G 10.0 % at 60 ms and 3.5 % at 200 ms, B 15.0 %; build-up G 95.0 %; biased lag 3.0 %;
noise CCD 0.079 % (0.63 % at +18 dB), tube 0.159 %; telecine 18 % grey -> 0.5036 (= 0.18^0.4); grain rms after the
5.5 MHz band limit 0.0092 (log10) against 0.0092 expected; Era 1987 swaps CCD for tube and 500T for 100T; Era 1995 swaps
the 1979-89 CCD telecine for the 1993 flying-spot.

Packaged app (Xvfb + Playwright): a 30 fps video through sample looks a, b and c, Year 1987 with Era lock (CCD became
tube), and a 1 s tube-camera MP4 export (lag and comet tails running), Run Log stages as expected, no errors.

## Not modelled (no data), named in the Run Log

Lens data; tube vertical resolution; flying-spot afterglow, aperture correction and spot noise; per-layer and
per-density grain; colour casts on film; negative toe and shoulder. The film path assumes the telecine colourist lines up
on the negative's base, so base density cancels.
