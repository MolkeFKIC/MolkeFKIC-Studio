# The 1985-1995 UK and Irish television sound chain: research for the AUDIO tab

Written 2 Dec 2026 for MolkeFKIC Studio's AUDIO tab, the sound partner of the TV Chain. Same window (1985-1995),
same places (UK and Ireland, PAL System I), same rule for sources (MolkeFKIC, 1 Dec 2026):

1. **Period original documents MolkeFKIC supplied** (route `owner_period_document`)
2. **Claude's research**: standards, period magazines and books, patents, then secondary pages (route `claude_research`)
3. **Google notes**: leads only, never a value (route `google_note`; none used here)

Every number the AUDIO tab uses is a row in `docs/audio-chain-spec.json`, and `npm run check:spec` proves each
sourced number appears in a quote below, word for word. Anything without a period source is marked
**STAND-IN** in the spec, in the app's tooltips and in this report, with the reason and what would close the gap.

## 1. The chain, in signal order

What a viewer heard went through these stages. The tab has one panel for each.

| Stage | What it is | Main effect on the sound |
|---|---|---|
| SA Desk and line-up | studio mixer, PPM meter, line-up tone | sets the level: everything is measured against line-up and the permitted maximum |
| SB Studio tape | the programme recorded and played back on studio VT (Betacam SP in Ireland, 1985-2001) | slight band limit, hiss, copy generations |
| SC FM sound transmitter | the System I mono sound carrier: 15 kHz limit, 50 µs pre-emphasis, programme limiter, ±50 kHz | treble-heavy sounds get squashed by the limiter; nothing above 15 kHz |
| SD NICAM 728 | digital stereo on its own carrier (UK from 1986/1989/1991) | 32 kHz sampling, 14 bits coded to 10 in 1 ms blocks, J.17 pre-emphasis |
| SE Reception and receiver | off-air path, FM demodulator, de-emphasis, intercarrier buzz | hiss from weak signals, a field-rate buzz |
| SF Home VCR | VHS linear (mono, the common machine) or VHS Hi-Fi | dull, hissy, wobbly linear sound; or near-CD Hi-Fi with a little head-switch buzz |
| SG TV set | the amplifier and the small loudspeaker(s) in the cabinet | thin, boxy, no bass, soft treble |

## 2. Sources

| Key | Source | Route | Date | In window? |
|---|---|---|---|---|
| sysI | Department of Trade and Industry, *Specification of Television Standards for 625-Line System I Transmissions in the United Kingdom* (MolkeFKIC's file `TV625lineUKspec.pdf`) | owner_period_document | 1984, reprinted and amended 1990 | yes |
| odtr | ODTR 00/022, licence to Radio Telefís Éireann (MolkeFKIC's file `odtr0027.pdf`) | owner_period_document | 2000 | no, after the window (it confirms RTÉ used the same System I sound) |
| j17 | CCITT Recommendation J.17, *Pre-emphasis used on sound-programme circuits*, Blue Book Fascicle III.6 (first Geneva 1972) | claude_research | 1988 | yes |
| hosgood | S. Hosgood, *All You Ever Wanted to Know About NICAM but were Afraid to Ask*, https://www.qsl.net/zl1vfo/nicam.htm | claude_research | 1997 | no (describes the 1986 system) |
| wiki-nicam | Wikipedia: NICAM, https://en.wikipedia.org/wiki/NICAM | claude_research | current | secondary |
| wiki-ppm | Wikipedia: Peak programme meter, https://en.wikipedia.org/wiki/Peak_programme_meter | claude_research | current | secondary |
| hsr85 | Carl Anthony, "HiFi Sound - A New Video Standard?", *Home & Studio Recording*, Feb 1985, pp. 10-11, https://www.muzines.co.uk/articles/hifi-sound-a-new-video-standard/6304 | claude_research | 1985 | yes |
| sencore | Sencore Tech Tip 190, *How VCR Hi-Fi Stereo Works* (Form 4626), https://xdevs.com/doc/Sencore/Sencore_Tech_Tips/TT190p%20-%20How%20VCR%20Hi-Fi%20Stereo%20Works.pdf | claude_research | undated, Hi-Fi VCR era (US trade note) | likely |
| beeching85 | Steve Beeching, *Domestic Videocassette Recorders*, 2nd edition, Newnes, https://worldradiohistory.com/BOOKSHELF-ARH/Servicing/Domestic-Videocassette-Recorders-Steve-Beeching.pdf | claude_research | 1985 | yes |
| palsite | Betacam format page, https://betacam.palsite.com/format.html | claude_research | current | secondary |
| rca85 | US patent 4,639,786, *Television sound signal processor* (RCA), filed 23 Oct 1985 | claude_research | 1985 | yes |
| rte-arch | RTÉ Archives: Betacam, then Betacam SP, predominant for production and live recording 1985-2001 (already in the TV Chain findings, gap 5) | owner_period_document | — | yes |

Leads not yet read (they would close stand-ins): P. Fockens et al., "Intercarrier Buzz Phenomena Analysis and
Cures", IEEE Trans. Consumer Electronics 27, Aug 1981, pp. 381-396 (buzz level); Beeching chapters 8 and 9 (VHS
long play and Hi-Fi audio, pp. 127-130, not in the text we could read); period *Which?* and *Television* magazine
set reviews (TV loudspeaker response); a Betacam SP (BVW-series) operation manual (audio S/N, Dolby C).

## 3. Quotes (the checker reads these)

Each quote is copied from the source. A row in the spec cites the quote by its tag.

- **[sysI-6.9a]** "The sound programme modulating signal frequency shall not exceed 15kHz."
- **[sysI-6.9b]** "The sound carrier shall be frequency modulated. The peak carrier deviation shall be ±50k Hz and there shall be pre-emphasis with a time constant of 50µs."
- **[sysI-6.9c]** "The voltage pre-emphasis characteristic is given by |g(f)| = [1+(2π T f)²]^1/2 where: time constant T = 50 x 10^-6 seconds"
- **[sysI-6.9d]** "400Hz Sound at +8dBm0 42.7kHz deviation" (the same line for BBC and IBA transmission)
- **[sysI-6.9e]** "Excessive deviation that might arise from the pre-emphasis of high frequency components is avoided by the use of programme limiters."
- **[sysI-6.7]** "The difference in frequency between the unmodulated sound signal carrier and the vision signal carrier shall be: 5.9996MHz ± 500Hz"
- **[sysI-6.8]** "The ratio between peak vision carrier power and the sound carrier power shall be approximately 5 : 1."
- **[sysI-2.8]** "fh = 15.625kHz"
- **[sysI-2.9]** "The field scanning frequency shall be: ffield = 2/625 X fh" (= 50 Hz)
- **[sysI-fig4]** Figure 4, field blanking: "25 LINES"
- **[odtr-8.3.3.2]** "Type of sound modulation F3E. Maximum frequency deviation ±50 kHz. Pre-Emphasis for modulation 50 µS"
- **[odtr-8.3.3.3]** "An additional carrier at 6.552 MHz above the vision carrier for the NICAM 728 multi channel sound system as specified in ITU-R Rec. 707 is permitted."
- **[odtr-ratio]** "Ratio of vision to sound effective radiated powers 10/1"
- **[j17-formula]** "Insertion loss = 10 log[(75 + (ω/3000)²) / (1 + (ω/3000)²)] dB" with ω = 2πf; Table 1/J.17: "0.8 kHz 13.10 dB", "2 kHz 6.98", "4 kHz 3.10", "10 kHz 0.68", "0 Hz 18.75"
- **[j17-tol]** "The de-emphasis network should have a complementary curve." Tolerance "± 0.25 dB"
- **[hosgood-a]** "Sound is digitised to 14 bits accuracy at a sampling rate of 32KHz."
- **[hosgood-b]** "The 14 bit original sound samples are companded digitally to 10 bits for transmission."
- **[hosgood-c]** "1ms worth of raw 14-bit samples (i.e. 32 samples)"
- **[hosgood-d]** "The upper frequency limit of a sound channel is 15KHz due to anti-aliasing filters at the encoder."
- **[hosgood-e]** "pre-emphasised to the CCITT 'J.17' curve"
- **[hosgood-f]** samples whose parity fails "are ignored and are replaced with a simple linear interpolation based on the nearest adjacent correct values."
- **[hosgood-g]** "(5.85MHz on System B/G or 6.552MHz on System I)"; frame of 728 bits per 1 ms: "704 data bits" plus 8 + 5 + 11 header bits
- **[wiki-nicam-a]** first NICAM stereo broadcast 18 July 1986 (BBC2, First Night of the Proms); IBA roll-out "began in 1989 with the Crystal Palace and Emley Moor transmitters"; BBC advertised stereo from "Saturday 31 August 1991"
- **[wiki-nicam-b]** "the power level of the NICAM signal should be at -20 dB with respect to the power of the vision carrier"
- **[wiki-ppm-a]** "Alignment level (0 dBu) and Permitted Maximum Level (+8 dBu) correspond to scale marks 4 and 6 respectively."
- **[wiki-ppm-b]** "a Type II PPM has an integration time of 10 milliseconds"; British Type II fall "24 dB in 2.8±0.3 s"
- **[wiki-ppm-c]** EBU R68 digital alignment: alignment level -18 dBFS
- **[hsr85-a]** Hi-Fi video sound has "a frequency response typically from 20Hz-20kHz", "wow and flutter less than 0.005%" and "a dynamic range of more than 80dB."
- **[hsr85-b]** "the heads rotate at 1500rpm" (PAL: 25 revolutions a second, two heads, so a head change every 1/50 s)
- **[hsr85-c]** "the tape travels either at 1.87cm/sec (Beta) or 2.34cm/sec (VHS)"; "About a millimetre of tape is left at the top for the conventional audio track."
- **[sencore-a]** table, "Conventional VCR": "50 Hz - 8 kHz", wow and flutter "0.2%", dynamic range "45 dB"
- **[sencore-b]** table, "Beta & VHS Hi-Fi (SP, LP, & SLP)": "20 Hz - 20 kHz", "0.005%", "80 dB"
- **[sencore-c]** "The left channel audio information modulates a 1.3 MHz carrier." "the right channel audio information modulates a 1.7 MHz carrier." (US NTSC note; PAL carriers differ, not used)
- **[sencore-d]** the linear track gives "poor frequency response, poor signal-to-noise ratios, high levels of wow-and-flutter"; Hi-Fi dropouts cause "a popping noise or static"
- **[beeching85-a]** "Tape speed is 2.339 cm/s" (VHS, PAL); VHS table "Audio track width ... 1.0 mm"
- **[beeching85-b]** "'linear' audio recording is a standard audio technique and is not covered" (so the book gives no linear audio figures)
- **[palsite-a]** Betacam: "50Hz - 15kHz Linear Tracks", "50Hz - 20kHz FM Tracks"; "Audio Track Width (1&2) 1.93 mm"
- **[rca85-a]** "buzz results when picture related phase modulated components of the picture carrier are transferred to the sound channel"
- **[rca85-b]** "Considerable buzz occurs at the horizontal line scanning frequency and multiples thereof."
- **[rte-arch-a]** Betacam, then Betacam SP, "became the predominant format in use by RTÉ for production and live recording between 1985 and 2001"

## 4. Findings, stage by stage

### SA Desk and line-up

- UK broadcast sound is lined up on the BBC PPM: **line-up (alignment) 0 dBu at PPM 4**, **permitted maximum +8 dBu
  at PPM 6** [wiki-ppm-a]. The System I spec's own reference, "400 Hz at +8 dBm0", is the same permitted maximum
  [sysI-6.9d], so the transmitter is designed around PPM 6.
- In a WAV file the tab uses the EBU digital alignment, **-18 dBFS = line-up** [wiki-ppm-c] (EBU R68; the digital
  mapping itself is a convention, not something a 1985 desk had). So PPM 6 = -10 dBFS. **Derived.**
- The PPM shown in the tab is the British Type II: 10 ms integration, 24 dB fall in 2.8 s [wiki-ppm-b].
- Microphones and the desk's own colour are **not modelled** (no measurable period source, and studio desks were
  close to flat across 15 kHz). The input gain is the only desk control.

### SB Studio tape

- Ireland: RTÉ used **Betacam then Betacam SP** for production and live recording, 1985-2001 [rte-arch-a]. UK
  studios also used 1-inch C and U-matic; we found no measured audio figures for those yet, so only Betacam is offered.
- Betacam linear tracks: **50 Hz - 15 kHz**; Betacam SP FM (AFM) tracks: **50 Hz - 20 kHz** [palsite-a].
- **STAND-IN:** the noise floor (linear 60 dB below permitted maximum with Dolby C, AFM 70 dB) and wow and flutter
  (0.05 %): no period Betacam audio data sheet yet. Gap: a BVW-series manual.

### SC FM sound transmitter (System I mono)

- Sound carrier 5.9996 MHz above vision [sysI-6.7], FM, **±50 kHz peak deviation**, **50 µs pre-emphasis**,
  programme frequencies **not above 15 kHz** [sysI-6.9a, 6.9b]. RTÉ: the same, F3E ±50 kHz 50 µs [odtr-8.3.3.2].
- Pre-emphasis curve |g(f)| = √(1 + (2πTf)²), T = 50 µs [sysI-6.9c]: +3 dB at 3.18 kHz, +13.7 dB at 15 kHz.
  **Derived** from the formula.
- 400 Hz at +8 dBm0 gives 42.7 kHz deviation [sysI-6.9d]. So full ±50 kHz is 20·log10(50/42.7) = **1.37 dB above
  PPM 6**, i.e. +9.37 dBu, -8.63 dBFS (peak of a sine). **Derived.**
- Programme limiters stop the pre-emphasised treble over-deviating [sysI-6.9e]. So the limiter sits **after**
  pre-emphasis and works on its threshold at full deviation: loud treble (cymbals, "s" sounds, sharp effects) gets
  pushed down more than bass. This is the main "TV sound" character of the FM path.
- **STAND-IN:** the limiter's attack (1 ms) and release (300 ms) and the 15 kHz filter's shape (8th-order
  Butterworth). The spec gives the limit, not the filter or the limiter's timing.

### SD NICAM 728 (stereo)

- 14-bit samples at **32 kHz**, companded to **10 bits** in blocks of **32 samples (1 ms)** [hosgood-a, -b, -c].
  Near-instantaneous companding: each block keeps the sign and the top 10 significant bits; the block's loudest
  sample sets how many low bits are dropped (0 to 4). Quiet passages keep all 14 bits; loud ones lose the bottom 4.
- Audio limited to **15 kHz** by the encoder's anti-aliasing filters [hosgood-d].
- **J.17 pre-emphasis** before coding, complementary de-emphasis after [hosgood-e, j17-formula, j17-tol]: loss
  18.75 dB at 0 Hz, 13.10 dB at 800 Hz, 0.68 dB at 10 kHz. Net flat; it shapes where the coding noise sits.
- Carrier 6.552 MHz on System I [hosgood-g, odtr-8.3.3.3]; error concealment by interpolation [hosgood-f]. Bit
  errors are **not modelled** (good reception assumed).
- Dates: BBC test broadcast 18 Jul 1986; IBA (ITV) roll-out 1989; BBC advertised stereo from 31 Aug 1991
  [wiki-nicam-a]. RTÉ: allowed by 2000 [odtr-8.3.3.3]; **start date not found** (gap, as in the TV Chain gap 5).
  The tab's Era lock offers NICAM only from 1986.
- **STAND-IN:** where the NICAM coder's 14-bit full scale sits against line-up. We put full scale at **+18 dB above
  line-up** (the same as the EBU digital mapping), so PPM 6 has 10 dB of headroom before J.17's treble lift.

### SE Reception and receiver

- The receiver's FM demodulator and **50 µs de-emphasis** undo the transmitter's pre-emphasis [sysI-6.9b];
  received hiss is shaped by the de-emphasis (FM noise rises with frequency before it).
- **STAND-IN:** the reception S/N choices (good 60 dB, average 50 dB, fringe 40 dB, all against full deviation,
  15 kHz band). The link from field strength to audio S/N depends on the set; no period figure found.
- **Intercarrier buzz:** sets that take sound from the 6 MHz beat between vision and sound carriers pick up the
  picture's phase modulation as buzz [rca85-a]. The patent puts it at the line frequency and its multiples
  [rca85-b]; line frequency is 15.625 kHz [sysI-2.8], just above the 15 kHz sound band, so what a viewer hears is
  the **field-rate** part: the 25-line field blanking [sysI-fig4] every 1/50 s [sysI-2.9], a 1.6 ms pulse at 50 Hz
  with its harmonics. **Derived** shape; the **level** (-50 dB below permitted maximum, 0 = off) is a **STAND-IN**
  (lead: Fockens 1981).

### SF Home VCR

- VHS PAL tape speed 2.339 cm/s [beeching85-a] (2.34 cm/s [hsr85-c]); the linear audio track is about 1 mm at the
  tape edge [beeching85-a, hsr85-c].
- **VHS linear (standard play):** **50 Hz - 8 kHz, 0.2 % wow and flutter, 45 dB dynamic range** [sencore-a];
  "poor frequency response, poor signal-to-noise ratios, high levels of wow-and-flutter" [sencore-d].
- **VHS linear long play: STAND-IN.** Half the tape speed; we halve the top frequency (4 kHz), add 3 dB of hiss
  and double the flutter. Gap: Beeching chapter 8 (p. 127).
- **VHS Hi-Fi:** **20 Hz - 20 kHz, 0.005 %, 80 dB** [sencore-b, hsr85-a]. Heads at 1500 rpm [hsr85-b], two heads,
  so a head change **50 times a second** (derived), heard as a faint buzz on quiet passages; dropouts "a popping
  noise or static" [sencore-d].
- **STAND-IN:** Hi-Fi's noise-reduction compander (2:1 in decibels, 20 ms), the head-switch buzz level (-62 dB
  below permitted maximum), the tape saturation curve, and the wow-and-flutter mix (a 0.5-6 Hz wander plus a
  capstan flutter near 12 Hz).

### SG TV set

- **STAND-IN, all of it.** No period measurement of a TV set's sound found yet. A typical 1985-95 set had one small
  oval speaker (stereo NICAM sets two) in a plastic cabinet: the stand-in is a 2nd-order high-pass at 150 Hz with a
  small resonance (Q 1.2), a 2nd-order low-pass at 7 kHz, and an amplifier that starts to clip 6 dB above permitted
  maximum. Gap: *Which?* or *Television* magazine reviews with response plots. "Line out" skips the set (for when
  Unity plays the sound through its own TV model).

## 5. Presets

| Preset | Path |
|---|---|
| Studio master | desk → Betacam SP linear (1 generation) → line out |
| Home TV, mono FM | desk → Betacam SP → FM transmitter → good reception → mono TV set |
| NICAM stereo TV | desk → Betacam SP → NICAM 728 → stereo TV set (1986 onward) |
| Off-air VHS (linear SP) | FM off air → VHS linear SP → mono TV set |
| Off-air VHS (linear LP) | as above at long play (stand-in figures) |
| VHS Hi-Fi from NICAM | NICAM off air → VHS Hi-Fi → stereo TV set |
| Fringe reception | FM, fringe reception, buzz → mono TV set |

## 6. What is not modelled (on purpose)

Microphones and rooms; desk EQ; NICAM bit errors and the switch to FM fallback; VHS dropouts (beyond the
head-switch buzz); TV set cabinet rattles; Dolby B on VHS linear (rare on PAL VHS); NTSC/US sound (BTSC, 4.5 MHz).

## 7. Open gaps (things that would turn stand-ins into sourced values)

| Gap | What | Where |
|---|---|---|
| A1 | Intercarrier buzz level | Fockens et al. 1981 (IEEE Trans. CE 27) |
| A2 | VHS linear long-play response and noise | Beeching 1985 ch. 8; period VCR data sheets |
| A3 | VHS Hi-Fi compander and head-switch level (PAL) | Beeching 1985 ch. 9; JVC HR-D series service manuals |
| A4 | TV set loudspeaker response | *Which?*, *Television* magazine, set service manuals |
| A5 | Betacam SP audio S/N, Dolby C | Sony BVW-series manual |
| A6 | Limiter attack and release at the transmitter | BBC / IBA engineering papers |
| A7 | NICAM coder alignment | BBC R&D Report on NICAM 728, NICAM 728 specification (BBC/IBA/BREMA 1986) |
| A8 | RTÉ NICAM start date | RTÉ Archives, RTÉ Guide |
| A9 | Off-air FM sound S/N on a domestic set at good, average and fringe signal | period receiver data sheets; BBC/IBA reception reports |
