# Radio and music, UK and Ireland 1982-1998: research for the AUDIO tab's RADIO & MUSIC side

Written 2 Dec 2026 for MolkeFKIC's RADIO & MUSIC work in the AUDIO tab. It is the source for every number in
`docs/music-spec.json` (checked by `npm run check:spec`). Same rules as the TV sound report
(`docs/audio/research-1985-1995-tv-sound.md`):

- Source precedence (MolkeFKIC): period original documents first, then Claude's research, then Google notes (leads only).
- Confidence: **H** = a period primary source (a magazine review of the time, a period standard or manual, the
  company's own words). **M** = a reputable later source (a circuit paper, a chip-level analysis, a later interview,
  Wikipedia with citations). **L** = inference or memory, not checked this session.
- Where nothing was found, the app uses a **stand-in**, labelled in the spec with the gap it is waiting on (section 6).
- Nothing in the library copies a real jingle, theme or sample. The research is used for **how** things were made
  and **what the machines could do**, never for what a particular tune was.

The research was done by three research passes on 2 Dec 2026 (synths and samplers; jingles, themes and library
music; the radio chain). A shared web-fetch limit stopped each pass early; what was not opened is listed as a gap.

## 1. What a period jingle, theme or library cue was (how the library is built)

| Finding | Conf. | Quote tag |
|---|---|---|
| A jingle is a **cut**; a station's set of cuts is a **package**; the cuts share a melody on the station name, the **logo**. | H (JAM's own words) | jam-cut, jam-package, jam-logo |
| Packages were custom or **syndicated**: the same backing tracks re-sung with a new name (the "resing"). | M/H | rw2000-resing |
| Singing was a 5- or 7-voice group singing together, recorded dry, reverb added in the mix, stacked. | M/H | rw2000-voices, dmn1999 |
| Every note was written out before the session; live strings and brass were preferred to MIDI-only parts. | H/M | jam-written, rw2000-live |
| UK commercial jingles started from the name ("We always start with the name of the shop or product"), fitted bars to the airtime, ads were 30 s, SMPTE sync, and were checked on a TV speaker. | H (Music Technology, Jul 1988) | pync-name, pync-30 |
| Library music came in sections of about 15 s so an editor could build a 30 s piece, never faded ("libraries abhor fades"), and was issued with **underscore** mixes without the melody, plus links, bridges and stings. | H (IM&RW Nov 1985; Sound On Sound Apr 1986) | lib-15s, lib-fades, lib-underscore |
| TV news music in stations' packages had 60, 30, 20, 15 and 10 second closes that "resolve at a precise time". | L (Wikipedia) | news-cuts |
| Donut = singing at the start and end with music in the middle; stab = a cut-down of a couple of seconds; bed = music a presenter talks over; sweeper 3-10 s between songs. | L (hobby sites) | term-donut, term-stab, term-sweeper |
| Channel 4's 1982 ident music was a four-note signature ("Fourscore", David Dundas). | M | c4-1982 |
| The orchestra hit (Fairlight ORCH5) was an 8-bit sample, heard "on every rap and techno-pop record of the early 1980s". | L/M | orch5 |
| A 1985 UK library composer's rig: Linn 9000 and Yamaha QX1 driving DX1, DX7, Juno-106, JX8P; a 1988 jingle suite: TX802, TX16W, JX8P, Midiverb 2, SPX90II. | H | rig-1985, rig-1988 |

**Not found (do not treat as fact):** tempos, keys and chord moves of period jingles. The usual habits (a
sus4-to-major lift on the logo, bVII-IV-I into the name, a key change up for the last logo, a held "button" chord,
brisk 120-135 bpm) are **design assumptions** (L), gap R1. The library uses them, labelled as such.

## 2. Instruments and studio gear

### FM (Yamaha DX7 family)
DX7: 6 sine operators, 32 algorithms, 16 voices, frequency ratios 0.50 to 31.00 (One Two Testing, Nov 1983, H).
The chip runs at 49,096 Hz, the DAC has a sign, an 11-bit mantissa and a 2-bit exponent, and an imperfect ~16 kHz
low-pass lets some aliasing through (Shirriff 2022, die-level, M). The DX7 II added 2 bits (Sound On Sound, Mar 1987,
H). TX81Z: 4 operators, 8 algorithms, 8 waveforms (Sound On Sound, May 1987, H).

### Analogue
Juno-106 (E&MM May 1984, H): DCOs, high-pass filter positions approximately 0 Hz, 350 Hz, 1 kHz and 5 kHz.
Juno chorus LFO rates: sources disagree (I ≈ 0.5 Hz, II ≈ 0.83 Hz, I+II ≈ 8-10 Hz from a modern write-up; owner
measurements on forums), M/L. Depths: not found (gap R4). Moog ladder patent US 3,475,623 (title H; 24 dB/oct L).

### Drum machines
TR-808 (Werner, Abel & Smith 2014, circuit analysis of the service schematic, M): six square "metal" oscillators at
205.3, 369.6, 304.4, 522.7 Hz plus two trimmed ones, factory-trimmed to 800 and 540 Hz (the cowbell); cymbal
band-passes around 3440 and 7100 Hz; the bass drum rings at about 49.5 Hz (Roland's chart says 56), its attack
raises the pitch by more than an octave for about 6 ms, and its pitch "sighs" from about 58 to 48 Hz over 300 ms.
TR-909: crash, ride and hats are 6-bit samples (M). LinnDrum 8-bit 28-35 kHz (M/L); SP-1200 12-bit 26.04 kHz (M);
MPC60 12-bit non-linear, fixed 40 kHz, 96 ppqn, swing 50-75% (Music Technology, Apr 1988, H); drum machines with
companding "usually 8" bits (Music Technology, Nov 1987, H).

### Samplers
Emulator II: 8-bit companded, "only 30kHz" (E&MM, Nov 1984, H; corrects the 27.7 kHz often quoted).
Mirage: 8-bit, 33 kHz (E&MM, Jul 1985, H). Akai S900: 12-bit, 16 kHz bandwidth (International Musician, Jul 1986, H;
its 40 kHz rate is L, gap R6). Roland S-50: 12-bit linear, 30 / 15 kHz (Sound On Sound, Dec 1986, H). Akai S1000:
16-bit, 44.1 / 22.05 kHz (Music Technology, Oct 1988, H). Fairlight Series III: 16-bit (Sound On Sound, Sep 1986, H);
Series I/II not verified (gap R5).

### Later synths
D-50 (1987, LA synthesis, 100 PCM samples, H), Korg M1 (1988, 4 MB of 16-bit PCM, H; rate L), Wavestation (1990,
H), E-mu Proteus (39 kHz, 16-bit, H). The library uses these as **era styles**, not as copied sounds.

### Effects
AMS RMX16 NONLIN 2: holds nearly level for the decay time, then "dies away very rapidly" (manual text, M/H); the
decay knob is uncalibrated (gate time is a stand-in, gap R7). Yamaha SPX90: 31.25 kHz, 20 Hz-12 kHz bandwidth
(International Musician, May 1986, H). Lexicon 480L: 44.1 / 48 kHz (E&MM, Sep 1986, H). SDE-3000: 3000 ms
(One Two Testing, Nov 1983, H). Boss CE-2: 5.12-51.2 ms BBD (ElectroSmash, M). RE-201 Space Echo head ranges
69-177, 131-337, 189-489 ms (UA measured, M). EMT 140 decay 0.5-5.5 s (UA, M). Vocoders: VP-330 10 bands,
VSM 201 20 bands (M). MIDI 31.25 kbaud (E&MM May 1984, H).

## 3. Radio chain

### FM, Band II (Harvey & Bohlman, *Stereo F.M. Radio Handbook*, London 1974, H; ITU-R BS.450-2, 1995, H)
±75 kHz deviation, 50 µs pre-emphasis in Britain, audio 30 Hz-15 kHz, pilot 19 kHz at 9%. Stereo makes hiss up to
22 dB worse; a mono listener to a stereo broadcast loses about 4 dB. Received S/N in the field: not found (gap R9).

### AM, medium wave
9 kHz channel spacing from 23 Nov 1978 (Hansard, 15 Jan 1976, H). BBC MW audio about 4.5 kHz (BBC Engineering 97,
1974, H); ITU-R BS.639 (1986): 4.4 kHz can hardly be exceeded at 9 kHz spacing (H). Orban Optimod-AM 9100A manual
(1985, H): the EBU limit of 5 kHz; "the average AM receiver is only flat to about 1.5-2kHz" (a study of fifteen early
1980s car and table radios). Received S/N, night fading and heterodyne whistle levels: not found (gap R10).

### Station processing (Orban manuals, H)
Optimod-FM 8100A (1980, rev. 1986): two bands, bass below 200 Hz, 10-15 dB gain reduction for pop formats, a
"Smart Clipper", a 15 kHz 24 dB/octave low-pass and a 30 Hz 18 dB/octave high-pass. The 8100A/XT2 six-band
accessory: bands at 150, 420, 700 Hz, 1.6, 3.7, 6.2 kHz; "no more than 5dB" density or it becomes a "wall of
sound". Optimod-AM 9100A: six bands, HF boost up to 22 dB above 6 kHz, bass boost up to 6 dB at 70-110 Hz.
Optimod-FM 8200 (digital): 1991. Attack and release times in ms are not in the manuals (gap R8).

### Playout
NAB cartridge standard (Dec 1975, H): 7.5 in/s, 50 µs, response within 2 dB 315 Hz-10 kHz (minimum), flutter
under 0.15%, S/N 50 dB mono. A real 1986 machine (Dynamax CTR10, H): ±2 dB 50 Hz-16 kHz, 0.12% flutter, S/N 57 dB
mono. Cassette (IASA TC-04, M): 120 µs (Type I) / 70 µs (Type II/IV) with 3180 µs, 4.75 cm/s. Dolby B (R. Dolby,
JAES 1983, H): 10 dB maximum noise reduction, high-pass at 1.5 kHz. Cassette response, S/N and flutter: L (gap R11).
Vinyl RIAA 3180/318/75 µs: L, not opened (gap R12). CD 44.1 kHz/16-bit (L).

### Listening sets
Philips Data Handbook C03, Loudspeakers (1985, H): small radio speakers 50 mm (Fs 420 Hz, 0.5 W) and 64 mm
(Fs 360 Hz, 1 W); "usually for radio, audio and television" 102 mm round (Fs 170 Hz, 4 W) and 102 x 154 mm oval
(Fs 130 Hz, 4 W). The bass cut sits near Fs (inference, L). Measured responses of whole sets: not found (gap R13).
Jukebox: Rowe AMI CD-100B CD jukebox, 1985 (M); a Rowe AMI record jukebox's mids run about 250 Hz-12 kHz (M,
pre-period). Room and cabinet: gap R14.

### Stations (context for presets)
Radio 1 on MW 1053/1089 kHz until 9 am, 1 Jul 1994; FM from Oct 1987 (M). Sunshine Radio, Dublin, 531 kHz, 1980 (M).
Radio Nova, Dublin, 88.1 FM / 819 kHz, 1981-86, JAM jingles (L). Capital Radio Dublin 1989, JAM launch package (M).

## 4. How the app uses this

- **Instruments** (`src/audio/music/`): 6-operator FM using the DX7 algorithm numbers, with the DX7's DAC (11-bit
  mantissa, 2-bit exponent) and 16 kHz output filter; analogue voices with a 4-pole ladder (L) and the Juno's
  high-pass positions; drum circuits from the 808 analysis; sampled machines through their own converters (bits,
  rate, companding) from the rows above; Juno-style BBD chorus, tape echo, plate, hall and the NONLIN-style gated
  reverb; vocoder band counts from the period units.
- **Library** (`src/audio/music/library.ts`): packages of cuts on one logo; 60/30/10/5 s cut-downs built in 15 s
  blocks; clean buttons, never fades; underscore versions without the melody; idents, news-style themes, beds,
  stings and one-shots in four era styles. No vocals are synthesised as words (vocoder choir pads only); MolkeFKIC can
  import his own singers.
- **Radio chain** (`src/audio/radio.ts`): playout, processor, transmitter, reception and the listening set, in that
  order, with the rows in `docs/music-spec.json`.

## 5. Quotes

Exact quotes where the source was read; lines marked *(paraphrase)* restate a spec list or table from the named
source in our words (the numbers are the source's). The checker finds every sourced number in these lines.

- **[jam-cut]** "We refer to an individual jingle as a 'cut'." (JAM Creative Productions, jingles.com)
- **[jam-package]** "A station usually uses a collection of related cuts, which is called a 'package'." (JAM)
- **[jam-logo]** "The cuts are usually tied together by a common musical theme, which is called the 'logo'." (JAM)
- **[jam-written]** "every note of every jingle is written out in advance" (JAM)
- **[rw2000-resing]** "the same instrumental tracks are used dozens of times for stations in different cities" (Radio World, 7 Jun 2000)
- **[rw2000-voices]** "an anachronistic 7- or 5-voice blend" (Radio World, 7 Jun 2000)
- **[rw2000-live]** "If you want the sound of strings and saxes, the real thing sounds better, hands down, all the time." (Radio World, 2000)
- **[dmn1999]** "the seven-voice group at JAM is unique" (Dallas Morning News, 3 Jan 1999)
- **[pync-name]** "We always start with the name of the shop or product or a phrase built around it." (Music Technology, Jul 1988)
- **[pync-30]** *(paraphrase)* Ads are 30 s; clients resisted "paying the extra ten pounds they'd need to buy themselves another ten seconds on air." (Music Technology, Jul 1988)
- **[lib-15s]** Library pieces "tend to fall into sections of around fifteen seconds in length", so an editor can build a 30 s jingle and "edit them cleanly" (about 15 s blocks, 30 s pieces). (International Musician & Recording World, Nov 1985)
- **[lib-fades]** "Music libraries abhor fades at the end of tracks." (Sound On Sound, Apr 1986)
- **[lib-underscore]** "thinned-down versions of up-front pieces, often without the melody line at all" (Sound On Sound, Apr 1986)
- **[news-cuts]** "60-, 30-, 20-, 15-, and 10-second versions of the close, designed to resolve at a precise time" (Wikipedia, Television news music; L)
- **[term-donut]** "singing at the beginning with music in the middle and singing at the end" (pauldenton.co.uk; L)
- **[term-stab]** "short cut down version of a jingle usually only a couple of seconds long" (pauldenton.co.uk; L)
- **[term-sweeper]** "A 3-10 second 'between the songs' ... piece of audio that connects two songs" (acknak.blogspot.com; L)
- **[c4-1982]** "Fourscore", a "four-note signature tune" (wearethemutants.com, 2017)
- **[orch5]** "the orchestral hit that was heard on every rap and techno-pop record of the early 1980s" (Musician, 1990, via Wikipedia)
- **[rig-1985]** *(paraphrase)* Linn 9000 + Yamaha QX1 driving DX1, DX7, Juno 106, JX8P; "Eight-track is common". (IM&RW, Nov 1985)
- **[rig-1988]** *(paraphrase)* Yamaha TX802, TX16W, Roland JX8P; Midiverb 2; SPX90II; NS10M plus a TV speaker as reference. (Music Technology, Jul 1988)
- **[dx7-a]** "16 note polyphony"; 32 algorithms; ratios shown "0.50 to 31.00"; 6 operators. (One Two Testing, Nov 1983; paraphrase of the spec list around the quotes)
- **[dx7-chip]** "for an overall audio rate of 49096 Hertz" (Shirriff, righto.com, 2022)
- **[dx7-dac]** "sign, 11-bit mantissa, and 2-bit exponent" (Shirriff, 2022)
- **[dx7-alias]** *(paraphrase)* An imperfect low-pass at about 16 kHz lets aliasing through: "there will be some aliasing… probably contribute to the DX7's characteristic sound" (Shirriff, 2022)
- **[dx7ii]** "increasing, by 2 bits, the bit resolution employed in the FM system" (Sound On Sound, Mar 1987)
- **[tx81z]** *(paraphrase)* 4 operators, 8 algorithms, "seven wave shapes other than sine", 8-note polyphony. (Sound On Sound, May 1987)
- **[juno-hpf]** "approximately 0Hz, 350kHz [sic], 1kHz and 5kHz" (E&MM, May 1984; 350 Hz meant)
- **[juno-chorus]** *(paraphrase)* Chorus I about 0.5 Hz triangle, II "~0.83 Hz triangle", I+II "~9 Hz… fast sine". (R. Tylman, modern; sources disagree)
- **[808-metal]** "nominal frequencies (or ranges) of 205.3, 369.6, 304.4, 522.7…" (Werner, Abel & Smith, ICMC-SMC 2014)
- **[808-cowbell]** "(800 and 540 Hz, respectively)" (Werner, Abel & Smith 2014)
- **[808-cymbal]** "center frequency around 3440 Hz… around 7100 Hz" (Werner, Abel & Smith 2014)
- **[808-kick]** *(paraphrase)* Bass drum centre about 49.5 Hz (Roland's chart: 56 Hz); the attack raises pitch more than an octave for about 6 ms; the pitch "sigh" falls about 58 to 48 Hz over 300 ms. (Werner, Abel & Smith, DAFx-14)
- **[909-bits]** "Hoshiai sampled them in 6-bit" (Wikipedia, TR-909, citing SOS 2014)
- **[linn]** "8-bit digital samples, 28–35 kHz" (Wikipedia, LinnDrum)
- **[meyer-8]** Companded drum machines: "(usually 8)" bits. (Chris Meyer, Music Technology, Nov 1987)
- **[sp1200]** "low 26.04 kHz sampling rate"; 12-bit linear. (Wikipedia, SP-1200)
- **[mpc60]** "fixed at 40kHz… 96ppqn"; 12-bit; swing 50-75%. (Music Technology, Apr 1988; spec list paraphrased after the quote)
- **[emu2]** "the sampling rate is only 30kHz"; 8-bit with companding. (E&MM, Nov 1984)
- **[mirage]** "eight-bit sample recording" at 33 kHz. (E&MM, Jul 1985; 8-bit and 33 kHz from the review's spec list)
- **[s900]** *(paraphrase)* 12-bit, 8 voices, 16 kHz bandwidth at full rate. (International Musician, Jul 1986)
- **[s50]** "12-bit linear", 30 kHz. (Sound On Sound, Dec 1986)
- **[s1000]** "switchable 44.1kHz/22.05kHz"; 16-bit. (Music Technology, Oct 1988)
- **[rmx-nonlin]** "decays only very slightly for a period of time… and then dies away very rapidly" (AMS RMX16 manual)
- **[spx90]** "31.25kHZ"; bandwidth 20 Hz-12 kHz. (International Musician, May 1986)
- **[sde3000]** "3000 milliseconds expandable to 4500" (One Two Testing, Nov 1983)
- **[ce2]** "a signal delay from 5.12 to 51.2ms" (ElectroSmash)
- **[re201]** *(paraphrase)* Repeat ranges: head 1 69-177 ms; "Head 2: 131 ms - 337 ms"; head 3 189-489 ms. (UA, measured)
- **[emt140]** "from 0.5 to 5.5 seconds" (UA EMT 140 manual)
- **[vocoders]** *(paraphrase)* Roland VP-330: 10 bands; Sennheiser VSM 201: 20 bands. (Wikipedia, List of vocoders)
- **[hb-dev]** "For Band II v.h.f. broadcast transmissions the deviation limits are ±75 kHz" (Harvey & Bohlman 1974)
- **[hb-pre]** "In Great Britain this is 50 µs for f.m. broadcast transmitters" (Harvey & Bohlman 1974)
- **[hb-band]** "in the audio frequency range of 30 Hz to 15 kHz" (Harvey & Bohlman 1974)
- **[hb-stereo]** Stereo hiss "reduced by up to 22 dB"; mono listeners "suffer about a 4 dB reduction in signal-to-noise ratio" (Harvey & Bohlman 1974)
- **[hansard-9]** "a uniform channel spacing of 9 kilohertz" (Hansard, 15 Jan 1976)
- **[bbc-am]** "restricting the audio frequency bandwidth of their m.f./l.f. transmissions to about 4.5 kHz" (BBC Engineering no. 97, Mar 1974; printed 4·5)
- **[bs639]** "an audio-frequency bandwidth of 4.4 kHz can hardly be exceeded" (ITU-R BS.639, 1986)
- **[orban-am-rx]** "the average AM receiver is only flat to about 1.5-2kHz" (Optimod-AM 9100A manual, 1985)
- **[orban-am-ebu]** "Certain international standards (such as those of the EBU) require limiting transmitted audio bandwidth to 5kHz" (9100A manual)
- **[orban-9100]** *(paraphrase)* Six bands; HF boost up to 22 dB above 6 kHz; bass boost 0 to +6 dB at 70-110 Hz. (9100A manual, 1985)
- **[orban-8100]** *(paraphrase)* Two bands, bass below 200 Hz; 10-15 dB gain reduction for pop; 15 kHz low-pass at 24 dB/octave; 30 Hz high-pass at 18 dB/octave. (Optimod-FM 8100A manual, rev. 1986)
- **[orban-xt2]** *(paraphrase)* Six bands at 150, 420, 700 Hz, 1.6, 3.7, 6.2 kHz; "We recommend no more than 5dB gain reduction". (8100A/XT2, 1986)
- **[nab-cart]** *(paraphrase)* 7.5 in/s; 50 µs; "within a 2 dB window from 315 Hz to 10 kHz"; flutter below 0.15%; S/N 50 dB mono. (NAB Cartridge Tape Standard, Dec 1975)
- **[dynamax]** "± 2 dB from 50 Hz- 16 kHz"; 0.12% flutter; S/N 57 dB mono. (Dynamax CTR10 brochure, 1986)
- **[iasa-cass]** *(paraphrase)* Type I 120 + 3180 µs; Type II/IV 70 + 3180 µs; 4.75 cm/s. (IASA TC-04)
- **[dolby-b]** "established the maximum noise reduction at 10 dB" / "set at 1.5 kHz" (R. Dolby, JAES, Mar 1983)
- **[philips-small]** *(paraphrase)* AD2099/Z 50 mm, Fs 420 Hz, 0.5 W; AD2071/Z 64 mm, Fs 360 Hz, 1 W: "Low power types are mainly used in small radios" (Philips C03, 1985)
- **[philips-mid]** *(paraphrase)* AD44322/X 102 mm, Fs 170 Hz, 4 W; AD46720/X 102 x 154 mm oval, Fs 130 Hz, 4 W: "usually for radio, audio and television" (Philips C03, 1985)
- **[jukebox]** *(paraphrase)* Rowe AMI JAL-200: woofer rolling off about 250 Hz, mids about 250 Hz-12 kHz. (Silicon Chip, Jul 2021; a 1963 machine)

## 6. Gaps

| Gap | What is missing | Stand-in until then | Where to look |
|---|---|---|---|
| R1 | Period tempos, keys and chord moves of jingles and themes | Library uses the usual habits (sus4 lift, bVII-IV-I, last-logo key change, button chord, 120-135 bpm), labelled L | Billboard / R&R jingle features (worldradiohistory), the 1983 Alfasound "making of" |
| R2 | DX7 envelope and detune ranges from a primary page | Envelopes in seconds, detune in cents | DX7 manual pages 20-40 |
| R3 | Analogue filter slopes (Juno 24 dB/oct, Moog ladder) from a primary page | 4-pole ladder | Juno-106 service manual; the patent text |
| R4 | Juno chorus depths, and which LFO rates are right | Depths 1.6 / 2.0 / 0.6 ms (chosen by ear against the rates) | Juno-60/106 service manual |
| R5 | Fairlight Series I/II and Oberheim DMX converter rates | 8-bit companded at 30 kHz (Fairlight II), 8-bit companded at 25 kHz (DMX) | Sound On Sound / E&MM reviews 1982-84 |
| R6 | Akai S900 sample rate | 40 kHz | Akai S900 manual |
| R7 | RMX16 NONLIN gate time (decay knob uncalibrated) | 280 ms | RMX16 manual tables, period reviews |
| R8 | Optimod attack and release times in ms; UK/Irish station settings | Attack 3 ms, release 150 ms (heavy) / 400 ms (light) | Studio Sound and Broadcast Sound 1980-89 |
| R9 | Received FM S/N in the field | 60 dB strong, 40 dB fringe (mono) | Practical Wireless, BBC Research reports |
| R10 | AM received S/N, night fading, 9 kHz whistle level | 45 / 32 / 24 dB; slow fading; whistle 6 dB under the hiss | ITU-R BS.560; BBC Research reports |
| R11 | Cassette response, S/N and flutter for a home deck | 40 Hz-13 kHz, 50 dB without Dolby, 0.12% | Hi-Fi Choice / Which? 1985-92 |
| R12 | RIAA and vinyl surface noise (page not opened) | rumble filter 25 Hz, surface hiss -62 dBFS, rare clicks | IASA TC-04 5.3.6 |
| R13 | Measured responses of whole portables, clock radios and car radios | Low cut at the Philips Fs, a treble roll-off and one cabinet peak, set by ear | Which?, Practical Wireless reviews |
| R14 | Pub jukebox cabinet and room | Two short room reflections (17 and 31 ms), 60 Hz-12 kHz | NSM / Wurlitzer 1980s service manuals |
| R15 | Playout S/N reference level | S/N taken from a level 6 dB under full scale | the machines' manuals |
