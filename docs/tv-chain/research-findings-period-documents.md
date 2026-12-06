# Findings: your documents and gap notes, checked (1 Dec 2026)

I read all the documents and photos you supplied and went through every note you typed into the gaps table. I checked each note against the documents. This file is the long version. The gaps doc has the short version in its new section 4.

**How to read the ticks.** ✅ = a document you supplied says the same. ⚠️ = sounds right, but nothing you supplied backs it (treat as a stand-in, not a fact). ❌ = a document you supplied says something different.

---

## 1. The short version

1. **Your documents settle or sharpen about 20 of the 33 gaps.** Gap 20 (snow and ghosting against picture grade) is closed. The best new hard numbers are for tube lag (12), tape and transmitter losses (17, 19, 21, 22), the TV set's colour trap and sharpness (23, 24), and the picture tube (25, 27, 29).
2. **Most of the Google notes are plausible, but few are backed by a document.** Roughly a third match your documents. Most of the rest are reasonable guesses written as if they were fact. Six are wrong against your own files (list below). So keep using them as leads, not as values.
3. **Six stand-ins should change**, because your documents disagree with them:

| Gap | Now | Your documents say | Suggested |
|---|---|---|---|
| 22 Transmitter | −170 ns pre-correction | UK System I spec: "no pre-correction for receiver delay characteristics" | **0 ns** (Irish practice still unknown) |
| 19 VHF reception | 48 dB weighted S/N at the set | The UK spec's own budget leaves about **46 dB weighted** at the transmitter, *before* the air path | **about 44 dB weighted** (grade about 4.5) |
| 23 TV colour trap | about 1.75 MHz wide | TDA8362 data sheet: trap Q = 2, so about **2.2 MHz** wide, at least 20 dB deep | **2.2 MHz, 20 dB** for an early-90s set |
| 27 Tube pitch | 0.65 mm (14"), 21" unknown | Philips 1989 handbook: 20" (51 cm) tube = **0.80 mm** stripe pitch | **0.80 mm** for the 51 cm set |
| 12 Tube lag | colour per tube channel | Mullard 1987: bias light is set so that **lag is not coloured** | lag **neutral** (same in R, G, B) |
| 5 RTÉ tape | Betacam or 1-inch C | RTÉ Archives page (your image.png): **Betacam, then Betacam SP**, was RTÉ's main format 1985 to 2001 | **Betacam SP** for look (b) |

4. **Wrong in the Google notes** (against your own files): the −170 ns pre-correction (22), "48 dB = grade 5" (19, 20), the trap Q and luma delay (23), the peaking centre frequency (24), "Philips T08 confirms gamma 2.35" (25: your T08 file is only the cover page), the 0.67 mm pitch for 20" (27), the knee-slope working in gap 8 (the number is right, the sum isn't), and "EBU R95 gives 6% overscan" (26: it doesn't).
5. **Your photos** are of a 1997 American Philips Magnavox set running NTSC games. They're good for the *texture* of a CRT, not for PAL numbers. The **240p Test Patterns** disc in one photo is the useful thing: it has grey-scale, PLUGE and overscan patterns that could measure that set's gamma and overscan (section 4).
6. **Your decision answers are saved to project memory.** The big ones: studio master for gameplay; home TV for menus, screens and over the existing effects; the app goes inside StudioCG.

---

## 2. Gap by gap

Only gaps with something new are listed.

### Camera

**Gap 1, Father Ted camera.** Nothing new in the documents. The Google note's sources are the same pages the research report used (TV Studio History: Hitachi SK-F710 at The London Studios, 1989-91 to 1997). Its claim of Ikegami HK-388W for series 3 is ⚠️: only that same web page. Status stays "Confirmed, details pending".

**Gap 2, tape format.** ⚠️ The note says Digital Betacam or D3, and admits nothing is published. No change.

**Gap 3, locations on film or video.** ⚠️ The note says video. But its evidence ("50i motion") is the very test you'd run, not a source, and the camera operator it names couldn't be checked. Still the best test: step through a DVD exterior field by field. If the picture changes every field, it's video. If it changes every second field, it's film.

**Gap 5, RTÉ kit.** ✅ **New and sourced:** your RTÉ Archives page says Betacam, then Betacam SP, "became the predominant format in use by RTÉ for production and live recording between 1985 and 2001". It also shows "RTÉ News camera 1985", a Sony Betacam camcorder. ⚠️ The note's other dates (1-inch C studio masters in the 1980s, NICAM in 1992-93, PALplus in 1995, DigiBeta mid-90s) have no source in your files. The RTÉ licence (ODTR 00/022, 2000) only shows NICAM was *allowed* by 2000. **Suggest:** look (b) tape becomes Betacam SP.

**Gap 6, capture tool.** Noted: simple, video or one key press saving 50 frames, a full image the app can read.

**Gap 7, knee point 0.88.** ⚠️ No document gives a factory knee. The note's "85-90%" is unsourced. A related sourced fact: Mullard's 1987 book says DBC Plumbicons handle highlights up to **16 × peak white (4 stops)** over an area 10% of picture height across. The tube sees far above white, so the knee does real work.

**Gap 8, knee slope 0.21.** The number holds; the note's sum doesn't. The note divides by (1.60 − 1.00). The knee starts at 0.88, so the right sum is (clip − knee) ÷ (peak − knee) = (1.03 − 0.88) ÷ (1.60 − 0.88) = **0.208**. The 1.60 is 2^1.5 to the power 0.45, the BBC's 1.5 stops after camera gamma. So 0.21 is consistent with a 1.03 clip and 1.5 stops of headroom. ✅ value, ❌ working.

**Gap 9, white clip 1.03.** ⚠️ The note's "ITC: +3 to 5%, never over 108%" isn't in any file. EBU R103 (2020) prefers a maximum of 105% (8-bit code 246), but it's a modern digital rule, not a 1990 one.

**Gap 10, detail.** EBU Tech 3237 (1983) confirms cameras had "contour correctors" but gives no numbers. ⚠️ The note's numbers are unsourced. No change.

**Gap 11, knee per colour.** ⚠️ No document. The note's Sony DCC description is plausible. No change.

**Gap 12, tube lag.** ✅ Now sourced:

| Tube | Condition | 50-60 ms | 200 ms | Source |
|---|---|---|---|---|
| Plumbicon XQ3440 (30 mm DBC) | no bias | L 9%, R 13%, G 10%, B 13% | 3%, 3.5%, 3%, 5.5% | Mullard 1987 data sheet |
| Plumbicon XQ1410 | bias 0 / 4 / 8 / 11 nA (40 nA signal, green) | 8% / about 4.3% / about 2% / about 0.8% | 2.5% / about 0.5% / about 0 / 0 | Mullard 1987, Fig. 3 (read off the graph) |
| Saticon H8397A | no bias / 10-15 nA bias | about 7% / about 1-2% (at 50 ms) | n/a | Hitachi 1977 data sheet |

Mullard also says: bias up to 3 nA in green, with red and blue **set so the lag is not coloured**. **Suggest:** model lag as neutral, about 2-4% at 60 ms for a biased 1987 studio tube. ❌ The note's "14% / 4.5%" is about the worst single channel with no bias, not typical. Its Saticon "8-10%" is a little high. ✅ The note is right that smear streaks are CCD-only.

**Gap 13, matrix and saturation.** Tech 3237 gives camera gamma 0.45, display gamma 2.8 (system about 1.3) and a gamma-corrector gain near black limited to **3-10**. That supports our black stretch. There are no matrix numbers, and Supplement 1 isn't in the files. ⚠️ The note's "BBC 0.8-0.85" and "Japanese cameras tuned to NTSC primaries" aren't in any file. Measuring the DVD frames on a vectorscope is still the way.

### Film and telecine

**Gap 14, telecine.** ✅ BBC ETD Info Sheet 15K (1971, so before our period) gives the Rank Cintel flying-spot chain in order:

1. photomultipliers
2. afterglow corrector
3. aperture corrector
4. 5.5 MHz band limit
5. **log**
6. 3 × 3 masking matrix
7. **gamma 0.4 (or 0.33)**
8. antilog

The grade unit gives master gain −2 to +4 dB and lift ±30%. BBC RD 1969/28 describes two kinds of flare. "a.c." flare spreads at edges. "d.c." flare is a uniform lift that rises with average picture level. Neither has percentages. ⚠️ The note's "21 kHz line rate, 7 MHz, 25 kV Brimar tube" isn't in the files. This gives the M3 telecine stage its *structure*; the values stay stand-ins.

**Gap 15, 16mm stock curves.** ✅ Kodak 7292 (SMPTE Journal, Sept 1986):

- speed EI 320 tungsten
- base densities about B 1.0, G 0.6, R 0.25
- slope about 0.6-0.65, straight for at least 2 log H
- green MTF about 50% at 30 cycles/mm

The note's base densities and slopes match. ⚠️ Its "7292 was Kodak's first T-grain stock" and the EXR grain numbers aren't in the paper as far as I could read it. The 7291, 7248, 7296 and 7293 curves are still missing.

**Gap 16, film frames.** No film frames came with this batch; the photos are CRT game screens. The note's list of shows (pre-HD *Only Fools*, *Bergerac*, *Lovejoy*, original-DVD *Morse*) is a good hunting list.

### Tape

**Gap 17, tape generations.** ✅ **New and sourced.** The DTI UK System I spec (1984, revised 1990) Appendix IV budgets a studio centre with **one PAL coder and 3 VTR passes** at:

- S/N **39 dB unweighted / 48 dB weighted** (chroma 42 dB)
- chroma/luma gain 7%, delay 53 ns
- K2T 5%
- differential gain 15%, differential phase 15°

That's a real per-studio figure to build look (b) from. ⚠️ The note's Betacam SP numbers (51 dB, 4.5/1.5 MHz, 1.5-2.5 dB lost per copy) are plausible but unsourced. I couldn't check that the two BBC reports it cites exist.

**Gap 18, home VHS.** Nothing new in the files. ⚠️ The note is plausible on SP/LP. ❌ Its "2H comb ... bleeds 2 lines (4 PAL fields)" is garbled.

### Transmission and reception

**Gap 19, Irish VHF reception.** ❌ The stand-in is too clean. The UK spec's budget for studio + network + main transmitter already comes to about **46 dB weighted (38 dB unweighted)**, *before* any air path. A viewer can't do better than the transmitter sends. On Rec. 654 that's about grade 4.6 at best. **Suggest about 44 dB weighted** for good rural reception (about grade 4.5), until you find off-air tapes. Other facts:

- The RTÉ licence sets vision:sound power at **10:1** (the UK is 5:1).
- Rec. 417's Band I minimum field strength is **48 dBµV/m** (the note says 46 ❌).
- ⚠️ The note puts Maghera on Slieve Callan near Ennistymon at 100 kW. I believe Maghera is in **east** Clare. Worth checking; it changes who had a clear path.

**Gap 20, snow and ghosting against grade.** ✅ **Closed** from CCIR Rec. 654 (1986):

- Noise (unweighted): grade 3 = 29 dB, grade 4 = 33 dB, grade 4.5 = 37 dB, grade 2 = 25 dB.
- Echo at 1 µs: grade 3 = 18 dB, grade 4 = 22 dB, grade 4.5 = 25 dB.
- Report 405: aim for 0.25 "imp" per impairment; imps add up.

The note's table matches for grades 2-4.5 ✅. ❌ "Grade 5 at 40 dB" can't be right: on this formula, grade 5 is never fully reached. ⚠️ Weighted is roughly unweighted + 6 to 9 dB; the UK spec shows that spread stage by stage. ⚠️ I haven't yet checked the delay corrections against Fig. 8.

**Gap 21, deflectors.** ✅ ComReg 12/18 and 12/59: deflectors picked up spill-over signals from Northern Ireland or Wales at a high site, boosted them and re-sent them locally on UHF, 4 channels each. They were licensed only from 1999 (about 150,000 subscribers then). That's **two air paths**. The UK spec's transposer column (also two air paths, properly engineered) budgets **45 dB weighted**, chroma delay 138 ns, differential gain and phase 28% and 28°. A deflector on a weak fringe signal would be worse than that. ⚠️ The note's 34-38 dB fits that direction, but its ghost values and the BBC 1992 report aren't in the files. **Suggest** look (d) starts at the transposer numbers, plus extra noise and an echo, then gets tuned on frames.

**Gap 22, transmitter.** ❌ **Contradiction.** The UK System I spec says the transmitted delay should be uniform, "there being **no pre-correction** for receiver delay characteristics". The note says System I mandates −170 ns in the UK and Ireland; your UK document says otherwise. Ireland isn't stated in the RTÉ licence. The UK main-transmitter budget is chroma delay 30 ns, K2T 2%, differential gain 7%, differential phase 4°. **Suggest 0 ns**, with pre-correction kept as an option.

### The TV set

**Gap 23, colour trap.** ✅ The TDA8362 data sheet (Philips, March 1994):

- trap at the subcarrier, **Q = 2** (so about 2.2 MHz wide at −3 dB), rejection **at least 20 dB**
- chroma band-pass Q = 3
- luma delay **480 ns**
- the trap only works on composite input

The 1980s TDA3562A decoder used an external trap, with the leftover 4.4 MHz at least 32 dB down. ❌ The note's Q 2.5-3 (1.5-1.8 MHz) and 330-470 ns don't match the data sheet. **Suggest** 2.2 MHz and 20 dB for an early-90s set. Keep a deeper option for 80s sets.

**Gap 24, sharpness.** ✅ TDA8362: boost = 1 + K × (1 − cos(180° × f ÷ 3.1 MHz)), built from 160 ns steps. It peaks at **3.1 MHz**, is flat at K = 0, softens down to K = −0.5, and eases off above 50 IRE. ❌ The note's "centred on 2.5-2.8 MHz" is wrong for this chip. The data sheet doesn't say where sets were left. In this formula, K = 0.2 means +40% at 3.1 MHz, so we should check that our 0.2 means the same thing.

**Gap 25, TV gamma.** The UK spec and Tech 3237 assume 2.8. The Philips 1989 handbook's drive curve reads about **2.5 from cut-off** (my reading of Fig. 16, approximate). ❌ The note says "Philips T08 confirms 2.35-2.45"; your T08 file is only the cover page. BT.1886 uses 2.4, not 2.35. **Suggest** building it as a 2.5 tube law plus a brightness (black-level) offset. With a typical knob setting, that gives the 2.35 you have now as its *effect*.

**Gap 26, overscan.** EBU R95 (2017, 16:9) gives action safe 3.5% and graphics safe 5% per edge, for modern screens. ❌ It doesn't say 6% or 88%, as the note claims. Period 4:3 safe areas and a test-card photo are still needed. Keep 6%.

**Gap 27, mask and phosphors.** ✅ Philips display handbook (1989), 20" tube A48EAC00X:

- vertical phosphor stripes, **0.80 mm pitch at centre**
- glass transmission 64% (52% tinted)
- europium red, sulphide green and blue
- **140 cd/m²** at 0.4 µA/cm²
- white 6500 K + 7 MPCD
- warm-up: picture after about 5 s, full at 15-20 s

The 16" tube is 0.55 mm. Mullard 1985 tubes: slotted mask, in-line guns. ❌ The note's 0.67 mm for 20" has no source. **Suggest 0.80 mm** for the 51 cm set.

**Gap 29, typical Irish set.** ✅ The Philips 1989 handbook supports the stand-in. The 51 cm class has a 480 mm useful diagonal (picture 404 × 303 mm), about 140 cd/m². Sold as "20 inch" in 1989. 8-9 picture heights = about 2.4-2.7 m.

**Gap 30, studio lighting.** BBC 15K (1971): about **2000 lux** is a "typical colour TV studio". The Saticon is rated at 2000 lux at f/4. Tech 3237: lamps nominally 3200 K, lower in practice (it uses 3100 ± 100 K for tests), which supports 2950 K. ⚠️ The note's "SK-F710 = 2000 lux at f/5.6" is unsourced. Its sum is fine (1500 lux → f/4.8), but then f/4 would need only about 1000 lux. **Suggest:** tube look (b) key 2000 lux at f/4.

**Gap 31, broadcaster limits.** The note's sum is right ✅: 100% bars peak at **+133%** (yellow, cyan) and **−33%** (red, blue). ⚠️ Its ITC/IBA legaliser limits (−24% to +125%) aren't in any file. R103 (2020) is a modern digital rule (−5% to +105%). The period ITC code is still needed.

**Gap 32, DVE filters.** ⚠️ Nothing in the files. The note's 5 MHz and 100-140 ns are unsourced guesses.

---

## 3. Documents that gave little or nothing

- **Philips T8 1986:** cover page only. The tube pages the research report wanted aren't in it.
- **CCIR 1990 volume (4.283):** recommendations only. The 1986 volume (4.282) had the useful reports.
- **Television (Servicing) magazine, Oct 1989:** period colour only (chassis named: Panasonic U3, Thorn TX9/TX10/TX90/TX100, ITT CVC45, Hitachi G8Q, Salora; A51 tubes). No values.
- **EBU R95 and R103:** modern (2017, 2020). Useful as limits for the app's own output, not as period values.
- **ODTR 00/022:** the station tables are blank forms; no Maghera data.

---

## 4. Your photos

| Photo | What it is | What it can measure |
|---|---|---|
| Rear label (importedphoto…154975) | **Philips Magnavox TS2554 C107**, chassis 25B700-7562, 120 V 60 Hz, made **September 1997**, Tennessee | Identifies the set: a 25" **US NTSC** set, two years past our period. Fine for CRT *texture*; not for PAL decoding or Irish-set numbers |
| Game screens (Fire Power 2000, U.N. Squadron, Turtles IV, tanks screen) | NTSC console output on that set | Bloom, mask texture, edge glow, how bright text "fattens". Colour fringes and dot crawl here are **NTSC**, so they're not PAL values |
| Crosshatch grid | Geometry test pattern | Shows bowed edges and **red misconvergence** at the left and right edges, and that the grid runs off the screen edges (overscan). Measurable if shot square-on and the pattern size is known |
| Close-ups (pilot face, helmet) | Mask and phosphor texture | Slot-mask stripes are visible, but there's no scale, so no pitch. Re-shoot with a mm ruler on the glass |
| Desert road (your attachment) | RF/composite artefacts | Rainbow moiré on fine detail: a good *look* target for the home-TV path |
| 240p Test Patterns (your attachment) | A modern homebrew test suite (NTSC, 256 × 224) | **The most useful one.** Its grey-ramp, PLUGE and grid/overscan screens could measure *that set's* gamma, black level and overscan. Shoot RAW, square-on, in a dark room, with a colour checker in frame |
| RTÉ Archives page (image.png) | RTÉ's Betacam history | Gap 5: Betacam/Betacam SP 1985 to 2001 |

A PAL set from 1985-95, ideally a 51 cm Philips, Ferguson or Grundig, would turn these photos into measurements for gaps 25 to 27.

---

## 5. Best next finds

1. **Irish practice on transmitter pre-correction** (22) and **any RTÉ transmitter numbers** (19). RTÉ engineering notes or the RTÉ Guide.
2. **Off-air tapes** from the west of Ireland, of RTÉ and of UK channels via deflectors (19, 21, 4).
3. **A camera maintenance manual** for knee, clip and detail (7-11). Any of the ones listed in the gaps table.
4. **A PAL CRT** to photograph with a ruler and the 240p patterns (25-27).
5. **Period ITC/IBA code** (9, 31).
