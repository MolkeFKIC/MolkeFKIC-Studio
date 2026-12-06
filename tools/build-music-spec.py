# Writes docs/music-spec.json (the RADIO & MUSIC numbers) from the rows below, stamping the research report's sha256.
# Edit a row here, run `python3 tools/build-music-spec.py`, then `npm run check:spec`.
import json, hashlib, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
report = 'docs/audio/research-radio-and-music-1982-1998.md'
sha = hashlib.sha256((root / report).read_bytes()).hexdigest()

S = {  # sources: route on MolkeFKIC's precedence list
 'jam': ('JAM Creative Productions, jingles.com (company pages)', True),
 'rw2000': ('Radio World, 7 Jun 2000, and Dallas Morning News, 3 Jan 1999 (via jingles.com)', False),
 'mt1988-pync': ('Music Technology, Jul 1988, "The Lure of the Jingle"', True),
 'imrw1985': ('International Musician & Recording World, Nov 1985, "Library Music"', True),
 'sos1986-kpm': ('Sound On Sound, Apr 1986, "KPM: a recorded music library"', True),
 'wiki-news': ('Wikipedia: Television news music', False),
 'hobby-terms': ('pauldenton.co.uk and acknak.blogspot.com radio jargon pages', False),
 'ott1983': ('One Two Testing, Nov 1983 (DX7 review; SDE-3000 review)', True),
 'shirriff': ('K. Shirriff, Yamaha DX7 chip reverse engineering, righto.com (2022)', False),
 'sos1987': ('Sound On Sound, Mar 1987 (DX7 II) and May 1987 (TX81Z)', True),
 'emm1984': ('Electronics & Music Maker, May 1984 (Juno-106) and Nov 1984 (Emulator II)', True),
 'tylman': ('R. Tylman, Juno chorus write-up (modern)', False),
 'werner2014': ('K. J. Werner, J. Abel, J. O. Smith, TR-808 circuit papers (ICMC-SMC and DAFx 2014)', False),
 'wiki-drums': ('Wikipedia: TR-909, LinnDrum, SP-1200', False),
 'mt1987-meyer': ('Chris Meyer, "Every Little Bit", Music Technology, Nov 1987', True),
 'mt1988-mpc': ('Music Technology, Apr 1988 (Akai MPC60) and Oct 1988 (Akai S1000)', True),
 'emm1985': ('Electronics & Music Maker, Jul 1985 (Ensoniq Mirage)', True),
 'im1986': ('International Musician, Jul 1986 (Akai S900) and May 1986 (Yamaha SPX90)', True),
 'sos1986-s50': ('Sound On Sound, Dec 1986 (Roland S-50)', True),
 'electrosmash': ('ElectroSmash, Boss CE-2 analysis (modern)', False),
 'ua': ('Universal Audio manuals: RE-201, EMT 140 (measured from hardware, modern)', False),
 'wiki-vocoders': ('Wikipedia: List of vocoders', False),
 'harvey74': ('Harvey & Bohlman, Stereo F.M. Radio Handbook (London, 1974)', True),
 'hansard76': ('Hansard written answer, 15 Jan 1976, broadcasting frequencies', True),
 'bbceng97': ('BBC Engineering no. 97, Mar 1974', True),
 'bs639': ('ITU-R BS.639 (1986)', True),
 'orban9100': ('Orban Optimod-AM 9100A manual, 3rd ed., Jun 1985', True),
 'orban8100': ('Orban Optimod-FM 8100A manual (rev. Jul 1986) and 8100A/XT2 six-band accessory (1986)', True),
 'nab1975': ('NAB Cartridge Tape Standard, Dec 1975', True),
 'dynamax86': ('Fidelipac Dynamax CTR10 cart machine brochure, 1986', True),
 'iasa': ('IASA TC-04 (cassette equalisation)', False),
 'dolby83': ('R. Dolby, J. Audio Eng. Soc. 31(3), Mar 1983', True),
 'philips85': ('Philips Data Handbook C03, Loudspeakers, 1985', True),
 'siliconchip': ('Silicon Chip, Jul 2021, Rowe AMI JAL-200 jukebox', False),
}
STAGES = {'LB': 'Library: how jingles, themes and library music were built', 'MU': 'Synthesisers', 'DR': 'Drum machines',
          'SM': 'Sampler and drum-machine converters', 'FX': 'Studio effects', 'RA': 'Radio chain'}

rows = []
def row(id, parameter, values, sources, quotes, conf, unit='', value=None):
    rows.append(dict(id=id, stage=id.split('.')[0], parameter=parameter, value=value, min=None, max=None, unit=unit,
                     values=values, sources=sources, quotes=quotes, confidence=conf, stand_in=False, derived=False))
def stand(id, parameter, values, reason, gap, unit=''):
    rows.append(dict(id=id, stage=id.split('.')[0], parameter=parameter, value=None, min=None, max=None, unit=unit,
                     values=values, sources=[], quotes=[], confidence='L', stand_in=True, stand_in_reason=reason, gap=gap))

# ---- library ----
row('LB.block', 'Library music is built in blocks of about this length, so an editor can cut it', {}, ['imrw1985'], ['lib-15s'], 'H', 's', 15)
row('LB.ad', 'Length of a commercial (radio or TV) a jingle is fitted to', {}, ['mt1988-pync'], ['pync-30'], 'H', 's', 30)
row('LB.cuts', 'Cut-down lengths of a theme close', {'lengths_s': [60, 30, 20, 15, 10]}, ['wiki-news'], ['news-cuts'], 'L', 's')
row('LB.voices', 'Jingle singers sing together as a group of this many', {'voices': [7, 5]}, ['rw2000'], ['rw2000-voices'], 'M')
row('LB.sweeper', 'Sweeper length range', {'min_s': 3, 'max_s': 10}, ['hobby-terms'], ['term-sweeper'], 'L', 's')
stand('LB.tempo', 'Brisk pop-radio jingle tempo range', {'min_bpm': 120, 'max_bpm': 135}, 'No period source states jingle tempos; the usual habit is used and labelled.', 'R1', 'bpm')
# ---- synths ----
row('MU.dx7', 'DX7: operators, algorithms, voices, frequency-ratio range', {'operators': 6, 'algorithms': 32, 'voices': 16, 'ratio_min': 0.5, 'ratio_max': 31}, ['ott1983'], ['dx7-a'], 'H')
row('MU.dx7_dac', 'DX7 output: sample rate, DAC (sign + mantissa + exponent), output filter', {'rate_hz': 49096, 'mantissa_bits': 11, 'exponent_bits': 2, 'lowpass_khz': 16}, ['shirriff'], ['dx7-chip', 'dx7-dac', 'dx7-alias'], 'M')
row('MU.dx7ii', 'DX7 II: extra bits of resolution over the DX7', {'extra_bits': 2}, ['sos1987'], ['dx7ii'], 'H')
row('MU.tx81z', 'TX81Z: operators, algorithms, voices', {'operators': 4, 'algorithms': 8, 'voices': 8}, ['sos1987'], ['tx81z'], 'H')
row('MU.juno_hpf', 'Juno-106 high-pass filter positions (the first is off)', {'pos2_hz': 350, 'pos3_khz': 1, 'pos4_khz': 5}, ['emm1984'], ['juno-hpf'], 'H')
row('MU.juno_chorus', 'Juno chorus LFO rates, modes I, II and I+II', {'i_rate_hz': 0.5, 'ii_rate_hz': 0.83, 'iii_rate_hz': 9}, ['tylman'], ['juno-chorus'], 'L')
stand('MU.juno_chorus_depth', 'Juno chorus delay sweep depths, modes I, II and I+II', {'i_ms': 1.6, 'ii_ms': 2.0, 'iii_ms': 0.6}, 'No service-manual figure found.', 'R4', 'ms')
stand('MU.ladder', 'Analogue low-pass filter poles (24 dB/octave ladder)', {'poles': 4}, 'Slope not read from a primary page.', 'R3')
row('MU.vocoder', 'Vocoder band counts (a string-machine vocoder; a studio vocoder)', {'small_bands': 10, 'large_bands': 20}, ['wiki-vocoders'], ['vocoders'], 'M')
# ---- drums ----
row('DR.808_metal', 'TR-808 metal oscillators (the last two trimmed to the cowbell values)', {'hz': [205.3, 369.6, 304.4, 522.7, 800, 540]}, ['werner2014'], ['808-metal', '808-cowbell'], 'M', 'Hz')
row('DR.808_cowbell', 'TR-808 cowbell oscillators (factory trim)', {'hz': [800, 540]}, ['werner2014'], ['808-cowbell'], 'M', 'Hz')
row('DR.808_cymbal', 'TR-808 cymbal band-pass centres', {'low_bp_hz': 3440, 'high_bp_hz': 7100}, ['werner2014'], ['808-cymbal'], 'M', 'Hz')
row('DR.808_kick', 'TR-808 bass drum: ring, attack pitch rise, pitch sigh', {'centre_hz': 49.5, 'chart_hz': 56, 'attack_ms': 6, 'sigh_from_hz': 58, 'sigh_to_hz': 48, 'sigh_ms': 300}, ['werner2014'], ['808-kick'], 'M')
row('DR.909_cymbal_bits', 'TR-909 crash, ride and hi-hat sample bits', {}, ['wiki-drums'], ['909-bits'], 'M', 'bits', 6)
# ---- converters ----
row('SM.linn', 'LinnDrum converter', {'bits': 8, 'rate_khz': 28, 'companded': False}, ['wiki-drums'], ['linn'], 'M')
stand('SM.dmx', 'Oberheim DMX-type companded drum machine converter', {'bits': 8, 'rate_khz': 25, 'companded': True}, 'Only the general "usually 8" bits companded statement was found (meyer-8); the rate is not known.', 'R5')
row('SM.emulator', 'Emulator II converter', {'bits': 8, 'rate_khz': 30, 'companded': True}, ['emm1984'], ['emu2'], 'H')
stand('SM.fairlight', 'Fairlight Series II converter (the orchestra-hit era)', {'bits': 8, 'rate_khz': 30, 'companded': False}, 'Series I/II not verified; 8-bit from the ORCH5 description (L).', 'R5')
row('SM.mirage', 'Ensoniq Mirage converter', {'bits': 8, 'rate_khz': 33, 'companded': False}, ['emm1985'], ['mirage'], 'H')
row('SM.sp1200', 'E-mu SP-1200 converter', {'bits': 12, 'rate_khz': 26.04, 'companded': False}, ['wiki-drums'], ['sp1200'], 'M')
row('SM.s900', 'Akai S900: bits and bandwidth at full rate', {'bits': 12, 'bandwidth_khz': 16, 'companded': False}, ['im1986'], ['s900'], 'H')
stand('SM.s900_rate', 'Akai S900 sample rate', {'rate_khz': 40}, 'The review gives bandwidth, not rate.', 'R6')
row('SM.mpc60', 'Akai MPC60: converter, timing resolution and swing', {'bits': 12, 'rate_khz': 40, 'companded': False, 'ppqn': 96, 'swing_min_pct': 50, 'swing_max_pct': 75}, ['mt1988-mpc'], ['mpc60'], 'H')
row('SM.s50', 'Roland S-50 converter', {'bits': 12, 'rate_khz': 30, 'companded': False}, ['sos1986-s50'], ['s50'], 'H')
row('SM.s1000', 'Akai S1000 converter', {'bits': 16, 'rate_khz': 44.1, 'companded': False}, ['mt1988-mpc'], ['s1000'], 'H')
# ---- effects ----
stand('FX.gated_reverb', 'Gated (non-linear) reverb hold time before the cut', {'gate_ms': 280}, 'The RMX16 NONLIN decay knob is uncalibrated (rmx-nonlin gives the shape, not the time).', 'R7', 'ms')
row('FX.spx90', 'Yamaha SPX90: sample rate and bandwidth (the late-80s reverb top end)', {'rate_khz': 31.25, 'low_hz': 20, 'high_khz': 12}, ['im1986'], ['spx90'], 'H')
row('FX.sde3000', 'Roland SDE-3000 maximum delay', {'max_ms': 3000, 'expanded_ms': 4500}, ['ott1983'], ['sde3000'], 'H')
row('FX.ce2', 'Boss CE-2 BBD delay range', {'min_ms': 5.12, 'max_ms': 51.2}, ['electrosmash'], ['ce2'], 'M')
row('FX.re201', 'Roland RE-201 Space Echo repeat ranges per head', {'head1_ms': [69, 177], 'head2_ms': [131, 337], 'head3_ms': [189, 489]}, ['ua'], ['re201'], 'M')
row('FX.emt140', 'EMT 140 plate decay range', {'min_s': 0.5, 'max_s': 5.5}, ['ua'], ['emt140'], 'M')
# ---- radio ----
row('RA.fm', 'FM Band II: deviation, pre-emphasis, audio band, stereo and mono noise penalties', {'deviation_khz': 75, 'pre_emphasis_us': 50, 'low_hz': 30, 'audio_khz': 15, 'stereo_penalty_db': 22, 'mono_penalty_db': 4}, ['harvey74'], ['hb-dev', 'hb-pre', 'hb-band', 'hb-stereo'], 'H')
stand('RA.fm_snr', 'FM received S/N (mono), strong and fringe signal', {'strong_db': 60, 'fringe_db': 40}, 'No field measurements found.', 'R9', 'dB')
row('RA.am', 'Medium wave: channel spacing, BBC audio bandwidth, ITU ceiling, EBU limit, typical receiver flat range', {'spacing_khz': 9, 'audio_khz': 4.5, 'itu_max_khz': 4.4, 'ebu_khz': 5, 'receiver_flat_khz': [1.5, 2]}, ['hansard76', 'bbceng97', 'bs639', 'orban9100'], ['hansard-9', 'bbc-am', 'bs639', 'orban-am-ebu', 'orban-am-rx'], 'H')
stand('RA.am_reception', 'Medium wave reception: low cut, S/N (strong, fringe, night), next-channel whistle under the hiss', {'low_hz': 100, 'snr_strong_db': 45, 'snr_fringe_db': 32, 'snr_night_db': 24, 'whistle_below_hiss_db': 6, 'fade_hz': 0.13}, 'No measured AM reception figures found.', 'R10')
row('RA.processor_fm', 'Optimod-FM 8100A: bass crossover, gain reduction for pop, output filters', {'bass_crossover_hz': 200, 'gr_min_db': 10, 'gr_max_db': 15, 'lpf_khz': 15, 'lpf_db_oct': 24, 'hpf_hz': 30, 'hpf_db_oct': 18}, ['orban8100'], ['orban-8100'], 'H')
row('RA.processor_xt2', 'Optimod 8100A/XT2 six-band limiter: band centres and maximum density', {'bands_hz': [150, 420, 700], 'bands_khz': [1.6, 3.7, 6.2], 'density_max_db': 5}, ['orban8100'], ['orban-xt2'], 'H')
row('RA.processor_am', 'Optimod-AM 9100A: bands, HF boost, bass boost', {'bands': 6, 'hf_boost_max_db': 22, 'hf_boost_above_khz': 6, 'bass_boost_max_db': 6, 'bass_lo_hz': 70, 'bass_hi_hz': 110}, ['orban9100'], ['orban-9100'], 'H')
stand('RA.processor_timing', 'Processor timing, clip ceiling and the AM HF boost used', {'attack_ms': 3, 'release_heavy_ms': 150, 'release_light_ms': 400, 'ceiling_dbfs': -1, 'am_hf_boost_db': 10, 'am_hf_from_khz': 2, 'clip_drive_db': 3}, 'The Optimod manuals give no attack or release times in ms.', 'R8')
row('RA.cart', 'Broadcast cart machine, 1986 (Dynamax CTR10) on the NAB 7.5 in/s, 50 us standard', {'speed_ips': 7.5, 'eq_us': 50, 'low_hz': 50, 'high_khz': 16, 'window_db': 2, 'flutter_pct': 0.12, 'snr_db': 57}, ['dynamax86', 'nab1975'], ['dynamax', 'nab-cart'], 'H')
row('RA.cart_nab', 'Cart at the NAB 1975 minimum (a worn or older machine)', {'low_hz': 315, 'high_khz': 10, 'window_db': 2, 'flutter_pct': 0.15, 'snr_db': 50}, ['nab1975'], ['nab-cart'], 'H')
row('RA.cassette_eq', 'Cassette equalisation and speed', {'type1_us': 120, 'type2_us': 70, 'lf_us': 3180, 'speed_cms': 4.75}, ['iasa'], ['iasa-cass'], 'M')
row('RA.dolby_b', 'Dolby B: maximum noise reduction and where it starts', {'max_nr_db': 10, 'hp_khz': 1.5}, ['dolby83'], ['dolby-b'], 'H')
stand('RA.cassette', 'Home cassette deck: response, S/N without Dolby, flutter', {'low_hz': 40, 'high_khz': 13, 'window_db': 3, 'snr_db': 50, 'flutter_pct': 0.12}, 'No period deck measurements read.', 'R11')
stand('RA.vinyl', 'Vinyl playout: rumble filter, surface noise, clicks per second', {'rumble_hz': 25, 'surface_dbfs': -62, 'clicks_per_s': 1.44}, 'RIAA page not opened; surface figures by ear.', 'R12')
stand('RA.playout_ref', 'Level the playout S/N figures are measured from', {'ref_dbfs': -6}, 'The machines\' reference level was not read.', 'R15', 'dBFS')
row('RA.speakers', 'Small radio and car / TV speakers: size, resonance, power', {'small_mm': 50, 'small_fs_hz': 420, 'small_w': 0.5, 'mid_mm': 64, 'mid_fs_hz': 360, 'mid_w': 1, 'round_mm': 102, 'round_fs_hz': 170, 'round_w': 4, 'oval_w_mm': 102, 'oval_h_mm': 154, 'oval_fs_hz': 130, 'oval_w': 4}, ['philips85'], ['philips-small', 'philips-mid'], 'H')
stand('RA.set_transistor', 'Transistor portable (50 mm speaker): bass Q, treble roll-off, cabinet peak', {'q': 0.9, 'high_khz': 5, 'peak_hz': 1800, 'peak_db': 4}, 'No measured whole-set response; low cut at the speaker Fs (RA.speakers), the rest by ear.', 'R13')
stand('RA.set_clock', 'Clock radio (64 mm speaker): bass Q, treble roll-off, cabinet peak', {'q': 0.8, 'high_khz': 6, 'peak_hz': 1200, 'peak_db': 3}, 'No measured whole-set response; low cut at the speaker Fs (RA.speakers), the rest by ear.', 'R13')
stand('RA.set_car', 'Car radio (102 x 154 mm oval): bass Q, treble roll-off, cabinet peak', {'q': 0.7, 'high_khz': 9, 'peak_hz': 2500, 'peak_db': 3}, 'No measured whole-set response; low cut at the speaker Fs (RA.speakers), the rest by ear.', 'R13')
row('RA.jukebox', 'Record jukebox mid-range speakers (a 1963 machine; the nearest data)', {'mid_low_hz': 250, 'mid_high_khz': 12}, ['siliconchip'], ['jukebox'], 'M')
stand('RA.set_jukebox', 'Pub jukebox cabinet and room: low cut, bass peak, two room reflections', {'low_hz': 60, 'q': 0.7, 'peak_hz': 120, 'peak_db': 3, 'refl1_ms': 17, 'refl2_ms': 31}, 'No 1980s NSM / Wurlitzer data; treble from RA.jukebox.', 'R14')

spec = {
 'schema': 'studiocg.music.spec/1', 'version': '0.1.0', 'updated': '2026-12-02',
 'about': 'Every number the AUDIO tab\'s RADIO & MUSIC side uses: 1982-1998 synths, drum machines, samplers, effects, the radio chain, and how jingles and library music were built. One row per number group, with sources, quotes, confidence and a stand-in flag. Check it with: npm run check:spec. Built by tools/build-music-spec.py.',
 'how_to_read': {'values': 'the named numbers', 'quotes': 'tags of quotes in the research report (section 5); the checker finds every sourced number in them', 'confidence': 'H = period primary source; M = later or secondary; L = inference', 'stand_in': 'true when no source gives the number; stand_in_reason says why and gap names the gap (report section 6)'},
 'precedence': ['owner_period_document: period original documents MolkeFKIC supplies', "claude_research: the research report and Claude's findings", 'google_note: leads only, never used as a value'],
 'documents': {'report': {'file': report, 'sha256': sha}},
 'sources': {k: {'title': t, 'route': 'claude_research', 'in_window': w} for k, (t, w) in S.items()},
 'stages': STAGES,
 'params': rows,
}
(root / 'docs/music-spec.json').write_text(json.dumps(spec, indent=1, ensure_ascii=False) + '\n')
print(len(rows), 'rows')
