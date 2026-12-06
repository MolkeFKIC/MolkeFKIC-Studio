# SOUND and MUSIC tabs (4 Dec 2026)

MolkeFKIC's brief (4 Dec 2026): two tabs, kept simple. **SOUND** edits and layers audio (voice-overs, atmospheres, sound
effects) and lets him try the period TV and radio sound and export with or without it. **MUSIC** makes music with a
MIDI keyboard or the mouse, copy and paste of blocks, and a few easy sliders instead of soft-synth option overload.
No AI. The review that led here: project files `audio/review/audio-gripes.html`; mock-ups `audio/sound-tab-mock.png`,
`audio/music-tab-mock.png`.

**The research outputs are untouched.** The TV sound chain (`src/audio/engine.ts`), the radio chain
(`src/audio/radio.ts`), the instruments and the 857-item library render exactly as before:
`test:audio-golden` and `test:music-golden` are bit-identical. Everything new is either an app extra that is off by
default or a new way to drive the same engines.

## SOUND (`src/audio/sound.ts`, inside the old AUDIO tab, `data-mode="audio"`)

- Six tracks (VOICE, ATMOS, SFX, MUSIC, two spare), clips with trims, fades (Smooth / Straight / Slow start), automatic
  crossfades where clips overlap on a track, a volume line (points), split, duplicate, delete, History.
- Record voice (`getUserMedia`, no browser clean-up), import any format (desktop: FFmpeg `media:decodeAudio`;
  browser: WAV reader or `decodeAudioData`).
- Clip extras, `src/audio/soundfx.ts` (app comforts, not period kit, plain DSP): Clean-up (70 Hz high-pass, 50 Hz
  harmonic notches, a 15 dB gate in the pauses, only when the clip has pauses), EQ presets, Room (the music engine's
  reverb), the volume line.
- Period sound: the whole mix and/or any track through a TV path (the LAB's presets or its current settings) or a radio
  chain. A track with its own chain is mixed alone, chained, then added (`mixSession` in `src/audio/music/session.ts`).
  CLEAN / THROUGH (B / A) while it plays.
- Export: Without / With / Both, MP3 (desktop, libmp3lame 320k, `media:encodeMp3`) or WAV, loudness As it is /
  YouTube (-14 LUFS) / Game (-18 LUFS, a stand-in house level, our choice), -1 dB peak ceiling with a 5 ms look-ahead
  limiter. Loudness is ITU-R BS.1770-4 integrated (checked against EBU Tech 3341 case 1 in `test:music`).
- The TV SOUND LAB (the old TV SOUND side, `src/audio/ui.ts`) is one button away. The old RADIO & MUSIC side
  (`src/audio/studio.ts`) was replaced by SOUND and removed.

## MUSIC (`src/music/model.ts`, `src/music/ui.ts`, `data-mode="music"`)

- A tune = a band of instruments, each with blocks (patterns) placed on Song lanes. Copies are linked (they share one
  pattern) until "Make this one its own".
- Notes (piano roll, Keep in key, Fix timing), Beats (16 steps a bar), keyboard (mouse, computer keys, Web MIDI),
  Record (R) into the looping block.
- Easy sliders (`src/audio/music/shape.ts`): Fade in, Sustain, Fade out, Bright, Tape; plus Room and Pan. In the
  middle they leave every instrument exactly as built (checked in `test:music`). Presets: As built, Soft, Punchy,
  Short, Swell, Bright.
- Era picks swap instruments for the era's machines (from the library's `STYLES`), notes kept.
- Renders through the library's own `renderSong`. Send it: To SOUND (MUSIC track), To EDIT, MP3 / WAV, MIDI (type 1,
  GM programs, drums on channel 10). Library items open in MUSIC with "Open in MUSIC" (`fromSong`).
- Tunes autosave to `localStorage` `fkic.music.tune`; Save / Open as JSON.

## To test by hand (needs the desktop app or hardware)

MP3 import and export (FFmpeg), the microphone permission prompt and a voice recording, a USB MIDI keyboard.
