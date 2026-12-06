# TV Chain M4: studio tape, home VHS and the deflector (1 Dec 2026)

Stage I (the studio's videotape, copied generation after generation), stage N (an off-air recording on a home 1/2-inch
recorder, played back) and the rural deflector in stage K. Code: `src/chain/tape.ts` (I and N), `src/chain/pal.ts`
(`reception`: the deflector; `pictureGrade`), controls in `ui.ts`, sample looks d and e in `presets.ts`. Every number is
from `docs/tv-chain-spec.json`; stand-ins are listed in each Run Log.

## Using it (MolkeFKIC)

1. **I Studio videotape** (both paths): pick the format and the number of generations (camera master, edit,
   transmission copy: 3 was typical in 1990). On by default: look a's 10-bit digital cassette, 2 generations, which is
   all but invisible. Era lock greys out formats that didn't exist yet.
2. **K Reception** (Home TV): **Deflector** swaps the single off-air path for two weak hops (from 1991). Under the
   controls the box shows the **picture grade** (5 = perfect, 1 = very annoying) worked out from the snow and the
   strongest ghost.
3. **N Home video recorder** (Home TV, off by default): turn it on for an off-air recording played back. SP or LP,
   emphasis clip, jitter, head switch, tracking, dropouts.
4. **Saved looks** now lists d (UK channel via a rural deflector, 1993) and e (look a recorded off air at LP).
5. Tape, the deflector and VHS run on the processor; when any is on, the graphics card isn't used for H to L (the status
   line and Run Log say so).

## Where each stage sits

Component formats (1/2-inch component oxide and metal SP, the rival metal format, D-1, D-5, the 10-bit digital cassette)
record Y and colour difference, so they run after G and before the PAL encoder. Composite formats (1-inch C, D-2, D-3)
and the 3/4-inch colour-under cassettes record the PAL signal, so they run on the composite lines after H. The deflector
replaces K's single path; the home recorder records what K delivers and plays it into the set's decoder (L).

The app names the formats generically (no trademarks): 1/2-inch component = Betacam / Betacam SP, rival metal format =
MII, 10-bit digital cassette = Digital Betacam, 3/4-inch = U-matic, home recorder = VHS.

## What each stage does

| Stage | Model | Source |
|---|---|---|
| I component | per generation: Y and colour difference each through a Gaussian channel that is the data sheet's dB down at its frequency (metal SP: Y -3 dB at 5.5 MHz, C -1.5 dB at 1.5 MHz; oxide Y -6 dB at 4 MHz), band-limited noise at the format's S/N (46 / 48 dB), Y/C delay 20 ns | `I.betacam_*`, `I.mii` |
| I digital component | one quantisation (a digital copy is a clone): D-1 8-bit, D-5 and the 10-bit cassette 10-bit, Rec. 601 scales | `I.d1_d5`, `I.digital_betacam` |
| I 1-inch C | per generation: 5.5 MHz low-pass, noise at 47 dB, 8-bit TBC quantise at 4 fsc | `I.1_type_c_*` |
| I D-2 / D-3 | one 8-bit quantisation of the composite at 4 fsc | `I.d2_d3` |
| I 3/4-inch | the colour-under recorder below with luma from the resolution (250 / 320 TVL x 0.01282 MHz), S/N 46 dB | `I.u_matic_*`, `I.tvl_bandwidth` |
| N luma | 6th-order 3.38 MHz low-pass on record and on play (LP 2.67 MHz stand-in); emphasis (1 + 5sτ)/(1 + sτ), τ 1.3 µs; white and dark clip on the emphasised signal; tape noise (σ 0.89 % of white SP, LP 3 dB worse) de-emphasised; coring on play | `N.luma_*`, `N.pre_de_emphasis`, `N.white_dark_clip_after_emphasis` |
| N colour | band-pass at fsc, demodulated, 0.4 MHz low-pass (horizontal colour smear), colour noise, 4.7 px delay, vertical blend of two lines, re-modulated on a fresh steady burst | `N.chroma_bandwidth`, `N.chroma_delay` |
| N faults | timebase jitter 100 ns (line-to-line random walk; a tenth reaches the colour phase, which PAL-D turns into saturation flicker); head switch over the bottom 7 lines of each field, 5 µs; tracking band 14 lines; dropouts repeat the line above | `N.timebase_jitter`, `N.head_switch`, `N.tracking_noise_band`, `N.dropouts` |
| K deflector | hop 1: 32 dB weighted with a 2 µs -10 dB ghost; hop 2: 38 dB with a 0.5 µs -14 dB ghost (hop 1's snow and ghost are re-broadcast); impulse specks at sync level, 0.3-1 µs; outages (a frame of snow) | look d (all stand-ins), `K.deflector_hop`, `K.impulse_interference` |
| K grade | CCIR five-grade from the 1992 table: weighted S/N minus 7.5 dB (middle of 6-9) on the noise scale; strongest ghost on the 1 µs echo scale; the worse of the two | `K.picture_grade_scale` |

## Measured (npm run test:chain, 73 of 73 on 1 Dec)

- 1/2-inch metal SP, one generation: Y -2.99 dB at 5.5 MHz (data sheet -3), B-Y -1.45 dB at 1.5 MHz (-1.5), luma S/N
  46.0 dB (46).
- Four generations: noise up 4.85 dB. The spec's stand-in rule says 10 log10 4 = 6.0 dB; the model is lower because
  each copy re-records the earlier copies' noise through its own channel, which softens it (expected from the channel:
  4.85 dB). **Differs from the spec's stand-in rule**; the rule has no measured source, the model follows the physics.
- D-1 after 3 generations: every luma value on the 219-step grid (one quantisation).
- Home VHS SP, record and play: luma -2.94 dB at 3.1 MHz (`N.resolution` 240 TVL = 3.1 MHz). Noise before coring
  σ 0.886 % of white (0.89 %).
- Grade at 44 dB weighted, no ghost: 4.44 (spec: about 4.5).
- Deflector hops 32 + 38 dB: 31.03 dB received.
- Era: 1987 moves the 1993 digital cassette to 1/2-inch metal SP; 1990 turns the deflector off.

Packaged app (Xvfb + Playwright): a 30 fps video through sample looks d, e and b, then a 1 s MP4 export with home VHS LP;
the Run Log lists I, H, J, K, N, L, M with grade 4.44; no errors.

## Honest notes

- **Look d's grade.** Look d expects "about grade 2-3". By the spec's own 1992 grade table its numbers give grade 1:
  the -10 dB ghost alone is past "very annoying" (the table puts grade 3 at 18 dB down), and 31 dB of snow is about 1.6.
  Either the look's ghost should be weaker (about -18 to -22 dB for grade 3-4) or the table and the look describe
  different things. The app shows the computed grade and keeps look d's numbers until there is a source.
- **Emphasis clip.** The spec gives 10-20 % overshoot with no definition of what it is a percent of. The app reads it as a
  share of the emphasis' largest spike (5 x sync-to-white). With 15 %, a full black-to-white edge leaves a dark streak:
  -0.17 of white 2.3 µs after the edge, -0.06 at 9 µs. The spec's "1-2 px" streak length can't come from a linear
  de-emphasis (its time constant is 6.5 µs); VHS's non-linear de-emphasis (`N.non_linear_de_emphasis`) isn't modelled.
- **Not modelled (no data):** 3/4-inch emphasis and clip; 1-inch C dropouts and FM de-emphasis (stand-in rows only);
  digital-cassette compression (2.34:1 DCT); quad 2-inch; S-VHS; RF modulator into the set; VHS non-linear de-emphasis.
