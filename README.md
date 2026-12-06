# MolkeFKIC Studio

![Version](https://img.shields.io/badge/version-v0.1.0--beta-E406A2) ![Platform](https://img.shields.io/badge/platform-Windows-00FF11)

A repository to re-create the incredible looks of 1990s text and graphics that we all grew up with and loved, as well
as the ability to make and draw pixel art, paint UV textures, and even edit video and make your own audio tracks.

Each tab copies a piece of period equipment to its published limits, so the results look right by construction: if the
real machine couldn't do it, the app won't let you.

**MolkeFKIC Studio is in beta (`v0.1.0-beta`).** It runs on Windows only for now, and things will change and break.
Bug reports are welcome on the Issues page.

## See it in action

Videos of the app in use are on YouTube at [@MolkeFKIC](https://www.youtube.com/@MolkeFKIC).

## What's inside

| Tab | What it does |
|---|---|
| HOME | Start page: a tile for every tab, recent work, tips and what's new. |
| CAPTION | Text captions on a 1980 broadcast caption generator: its fonts, colours, edges and roll and crawl. |
| PAINT | Pictures on a 1980s broadcast paint system: its brushes, palette and typefaces. |
| TV CHAIN | Runs pictures and video through the 1985-1995 PAL television chain, from studio lights and cameras through tape and transmission to a living-room TV. |
| SOUND | Edits and layers voice, atmosphere and effects, with optional period TV and radio sound. |
| MUSIC | Writes period-style music with a MIDI keyboard or the mouse. |
| EDIT | A timeline that puts captions, pictures, video and sound together and exports the finished piece. |
| DVE | Digital video effects and wipes from 1980s and 1990s studios: flips, spins, page turns, cubes and picture-in-picture. |
| HOME COMPUTER | Draws inside the screen modes and colour rules of home computers from 1981 to 1995. |
| TEXTURE | Paints textures for 3D models, with period palettes. This is the one deliberately modern tab. |
| PRINT LAB | Photo prints, instant pictures, newspaper print, photocopies and faxes from 1985 to 1995. |
| CAMCORDER | Home video from consumer camcorders of 1985 to 1995, with every on-screen indicator. |

Every tab has its own manual inside the app. Press **HELP** (top right) or **F1**.

## Where the numbers come from

Every limit the app enforces comes from a written source. Where no source gives a number, the app uses a stand-in and
labels it as one. The main sources are:

- **Picture chain:** ITU-R recommendations BT.470, BT.601, BT.500, BT.654 and BR.265; EBU technical documents and
  Technical Review papers; BBC Engineering and BBC Monograph papers; the UK System I transmission specification; camera
  tube and film stock data sheets; period camera manuals and catalogues; SMPTE RP 105; and studio histories from
  tvstudiohistory.co.uk, pebblemill.org and the Science Museum Group collection.
- **Sound and radio:** the UK System I specification, CCITT J.17, published NICAM and VHS Hi-Fi descriptions, period
  books on video recorders and FM radio, ITU-R BS.450 and broadcast audio processor manuals.
- **Caption and paint:** the caption generator's brochure, font library and option sheets, and published histories of
  the paint system.
- **Video effects:** a 1984 effects unit operator's guide, 1986 and 1990 trade press reviews and buyers' guides, a
  period effects unit user guide, and the SMPTE wipe code list.
- **Home computers:** period hardware documentation for screen modes and palettes, and Pepto's measured Commodore 64
  palette (the one VICE and FFmpeg use).
- **Print lab:** instant film data sheets, CCITT T.4 for fax, a 1961 photocopier patent and newspaper printing
  references.
- **Camcorder:** the picture chain sources above, plus consumer camcorder service manuals.

## Install the Windows beta

1. Open the **Releases** page of this repository and download `MolkeFKIC-Studio-Setup.exe` from the newest release.
2. Double-click it. The installer isn't code-signed yet, so Windows may show "Windows protected your PC". Click
   **More info**, then **Run anyway**.
3. Follow the installer. It adds desktop and Start menu shortcuts.

To remove it, go to Windows **Settings > Apps** and uninstall MolkeFKIC Studio.

## Free to use

MolkeFKIC Studio is free. Anything you make with it is yours to use however you like, and you don't need to credit
anyone.

The code is released under the [MIT licence](LICENSE). If you reuse or redistribute the code, keep the licence and
credit **MolkeFKIC**.

## Third-party parts

The app ships these, each under its own licence:

- Open typefaces under the SIL Open Font License 1.1 and Apache 2.0, used as look-alikes for period typefaces.
- Bedstead teletext characters by bjh21 (public domain, CC0).
- The gl-transitions shader collection (MIT), as the DVE tab's optional modern extras.
- FFmpeg (LGPL build), run as a separate program to read and write video.

## Build from source

You need [Node.js](https://nodejs.org) 22 and Windows for the installer build.

```sh
npm ci            # install dependencies
npm run dev       # run in the browser with live reload
npm run verify    # run every check
npm run dist:win  # build the Windows installer
```

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
