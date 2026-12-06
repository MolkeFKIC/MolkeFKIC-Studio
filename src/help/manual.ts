// The HELP manual's own pages (3 Dec 2026): for each tab, the chapters that come before its HELP sections (what the tab
// is for, a numbered tour of the screen, how a job goes from start to finish) and any that come after. The rest of each
// manual is the tab's sections in src/help.ts and its keys in src/keys/. Plain words: change a line here when the tab
// changes. Pictures live in public/help/ (the tour pictures are made by tools/help-shots.cjs).
//
// Writing a block:
//   { p: 'A paragraph. **bold** and `Ctrl + Z` key caps work.' }
//   { steps: ['First…', 'Then…'] }           numbered steps          { list: ['…', '…'] }   bullet points
//   { tip: 'A tip from Molke.' }              (warn: true for a "Careful!")
//   { pic: 'file.jpg', caption: '…' }         a picture in public/help/ (wide: true for the full width)
//   { tour: 'paint' }                         the tab's screenshot with its boxes numbered (+ the box notes below)
//   { rows: [['Name', 'What it does'], …] }   a two-column list       { keys: 'paint' }   that tab's keys
//   { see: [['paint', 'Layers (an app extra)'], …] }   links to chapters
import type { HelpTab } from './shortcuts';
import { HELP_SETS } from '../texture/help-sets';
import { HELP_PAINTED } from '../texture/help-painted';
import { HELP_LAYERS } from '../texture/help-layers';
import { HELP_MATERIALS } from '../texture/help-materials';
import { HELP_GENERATORS } from '../texture/help-generators';
import { HELP_IMPORT } from '../texture/help-import';
import { HELP_BAKE } from '../texture/help-bake';
import { HELP_EXPORT } from '../texture/help-export';
import { HELP_DOCKS } from '../texture/help-docks';
import { LIGHTING_HELP } from '../texture/help-lighting';
import { VIEW_HELP } from '../texture/help-view';

export type Block =
  | { p: string } | { steps: string[] } | { list: string[] } | { tip: string; warn?: boolean }
  | { pic: string; caption: string; wide?: boolean } | { tour: string } | { rows: [string, string][] }
  | { keys: HelpTab } | { see: [HelpTab, string][] };
export interface Chapter { title: string; blocks: Block[] }
/** The TEXTURE help files come in three shapes: paragraphs (body or lines) or a list of name and text pairs (items). */
type TextureHelp = { title: string; body?: string[]; lines?: string[]; items?: [string, string][] };
const textureChapter = (h: TextureHelp): Chapter => ({ title: h.title, blocks: h.items ? [{ rows: h.items }] : (h.body ?? h.lines ?? []).map((p) => ({ p })) });
export interface Manual {
  /** one line under the tab's name at the top of its manual */
  blurb: string;
  /** chapters before the tab's HELP sections, and after its keys */
  before?: Chapter[]; after?: Chapter[];
  /** a short note for each box on the tour picture, by the box's title */
  boxes?: Record<string, string>;
}

const tour = (tab: string): Chapter => ({ title: 'A tour of the screen', blocks: [
  { p: 'Every box has a number on the picture. Click a box\'s title to fold it away, drag it to dock it on the left, float it, or send it to its own window (another monitor). Settings > Reset layout puts everything back in every tab, without touching your pictures.' },
  { tour: tab },
] });

export const MANUAL: Partial<Record<HelpTab, Manual>> = {
  caption: {
    blurb: 'The 1980s character generator: captions, name straps, title cards, credit rolls and crawls, to the real machine\'s limits.',
    before: [
      { title: 'What this tab is for', blocks: [
        { p: 'CAPTION copies a broadcast **character generator** of the early 1980s: the box a station used for every name strap, score, weather map and closing roll. The letters, colours and scan lines are the real machine\'s, so anything you make looks right by construction.' },
        { pic: 'pics/caption-roll.jpg', caption: 'A parental guidance warning, made from a template and typed over.' },
        { list: ['**Eight colours, no more.** The machine had eight colour keys; so does this.', '**Fonts only at their library sizes**, traced from the original font sheets.', '**Colour by whole scan lines.** Coloured bands sit behind rows; boxes come from the vision mixer.', '**Real motion**: rolls up or down, crawls left or right, at the machine\'s own rates.'] },
        { p: 'How you work is modern: a caption is **one canvas with layers** (text blocks, bands, boxes and logos from PAINT), not numbered pages. A credit roll is one text block as long as it needs to be. Each text block holds still, rolls or crawls on its own, so a locked WARNING title can sit still while the text under it rolls.' },
        { tip: 'If the real machine couldn\'t do it, this tab won\'t let you. When something is refused, the line under the picture says why.' },
      ] },
      tour('caption'),
      { title: 'A name strap from start to finish', blocks: [
        { steps: ['In **Captions**, pick the **Name strap** template and press **New from it**.', 'Click the name on the monitor and type over it. `Enter` starts the second row (the job title).', 'Select the job title (drag across it) and press a smaller FONT key and a COLOR key above the monitor.', 'In **Rows**, set **Edging** to drop shadow so it reads over any picture.', 'In **Caption**, turn on **See-through background**, then **Export PNG** for the game, or **Send to EDIT**.'] },
        { tip: 'The ruler down the left shows the scan line each row sits on. The Box and Band tools draw on the machine\'s own grid: just drag.' },
        { see: [['caption', 'Typing on the monitor'], ['edit', 'Getting things in']] },
        { pic: 'pics/caption-credits.jpg', caption: 'A closing credits roll. The ruler down the left shows the scan lines each row sits on.', wide: true },
      ] },
      { title: 'A held title over a roll', blocks: [
        { steps: ['Type the title (WARNING) in one text block and lock it in **Layers**.', 'Press **+ Text** for a second block and paste or type the roll text.', 'With the second block picked, set **Motion** to Roll and press **Fit rate** (or pick a rate).', 'Press **Window under held layers** so the roll disappears under the title, then **Play** (Ctrl + Enter).'] },
      ] },
    ],
    boxes: { Monitor: 'the caption as it goes to air; click it to type, drag to select, draw boxes and bands', Captions: 'the captions in this file, templates and New from it', Layers: 'text blocks, bands, boxes and logos: show, lock, order', 'Selected layer': 'where the picked layer sits: top line, spacing, sideways shift', Rows: 'the look of the selected rows: position, edging, italic, width, flash' },
  },
  paint: {
    blurb: 'The paint system: pen pressure, airbrush, paint that mixes, stencils, cut and paste, layers and animation.',
    before: [
      { title: 'What this tab is for', blocks: [
        { p: 'PAINT copies a 1980s broadcast **paint system**: a 720 x 576 PAL frame store, a pressure pen, an airbrush, paint that really mixes, stencils and the famous cut-out that you paint with like a stamp.' },
        { p: 'Around the machine there are modern comforts (layers, History, zoom, side panels). They make working easier but never change the picture: every export goes through the machine\'s own frame store and colour limits.' },
        { pic: 'pics/paint-layers.jpg', caption: 'Layers: a picture, text and paint floating above the frame store while you work.' },
        { tip: 'Hold your pen on one of your pots to fill it with the colour you\'re painting with. Then mix in the white mixing area, like real paint.' },
      ] },
      tour('paint'),
      { title: 'A title card from start to finish', blocks: [
        { steps: ['In GRAPHICS, use **grad fill** for a period sky.', 'Pick **air brush** and a soft colour; press lightly for a glow.', 'Type the title with the Text box (it becomes a layer you can move).', 'Cut a shape with PASTEUP and paint with it: the cut-out stamps wherever the pen goes.', 'LIBRARY › **export** for a PNG, or **export key** for a see-through background.'] },
        { see: [['paint', 'Layers (an app extra)'], ['paint', 'Menus'], ['paint', 'Palette and mixing colours']] },
        { pic: 'pics/paint-brush.jpg', caption: 'Brush hardness: the same stroke from a soft airbrush to a hard edge.', wide: true },
      ] },
    ],
    boxes: { Picture: 'the frame store; paint here', Menu: 'PAINTING, GRAPHICS, PASTEUP, ANIMATION, LIBRARY', Tools: 'the styles and settings for the menu you\'re in', Select: 'box or lasso part of the picture, invert or clear it', Stencil: 'DRAW STEN, use, reverse and clear the stencil', Colour: 'the pots: standard colours and your own 35', Layers: 'pictures and text floating above the frame store', History: 'every step in plain words; click to go back', 'Mixing area': 'mix paint like a real palette', View: 'safe areas, tracing picture, working area' },
  },
  chain: {
    blurb: 'Run any picture or video through a 1985-95 TV chain: camera, film, studio, PAL, tape, transmitter and the set at home.',
    before: [
      { title: 'What this tab is for', blocks: [
        { p: 'TV CHAIN is a measured model of the whole picture chain of 1985-95 UK and Irish television, from the studio lights to the tube in the living room. Put in a game capture, a photo or a video, pick a look, and it comes out as it would have looked on a TV of the time.' },
        { p: 'Every number comes from period documents and research (the spec table checks them), and the game\'s Broadcast look is tuned to match it.' },
        { pic: 'pics/chain-home.jpg', caption: 'A test card through the home TV look: PAL colour smear, the tube\'s softness and a little noise.' },
        { tip: 'Drag on the picture to wipe between before and after. B, A and W switch quickly once the picture is clicked.' },
      ] },
      tour('chain'),
      { title: 'A video from start to finish', blocks: [
        { steps: ['**Open…** a photo or video (or **Capture folder…** for a Unity capture). Or drop it on the picture.', 'Pick a **Look** (studio master, home TV, VHS, a weak signal…).', 'Line it up with **Move** if it needs it (this is before the chain; the chain itself is untouched).', 'Check it: **S** for the waveform and vectorscope, **F** for full screen.', 'Export the video or frames. A Run Log is saved beside every export.'] },
        { see: [['chain', 'Getting a picture in'], ['chain', 'The look and the stages'], ['chain', 'Saving and checking']] },
        { pic: 'pics/chain-vhs.jpg', caption: 'Before and after, with the wipe: colour bars through a home VHS recording.', wide: true },
        { pic: 'pics/chain-era.jpg', caption: 'Era lock set to 1987: only equipment from that year or earlier can be picked.', wide: true },
      ] },
    ],
    boxes: { Picture: 'the picture after the chain (drag to wipe)', Source: 'open a picture, a video or a capture folder', 'Position (move the picture in the frame)': 'line the picture up before the chain', Look: 'pick, save and load whole looks', 'A · Lighting': 'the first stage; the stages carry on below' },
  },
  audio: {
    blurb: 'Layer voice, atmospheres and sound effects, then try them through 1985-95 TV and radio sound and export with or without it.',
    before: [
      { title: 'What this tab is for', blocks: [
        { p: 'SOUND is where you **edit and layer** sound: voice-overs, atmospheres, effects and music on six tracks, with fades, crossfades and a volume line. **Period sound** puts the whole mix (or one track) through the 1985-95 TV or radio chain so you can hear it CLEAN or THROUGH, and **Export** saves it without, with, or both. The **TV SOUND LAB** button opens the full TV sound chain, stage by stage, for one sound.' },
        { pic: 'pics/sound-session.jpg', caption: 'SOUND: tracks on the left, the library and the clip\'s controls in the console.', wide: true },
        { pic: 'pics/audio-nicam.jpg', caption: 'TV SOUND LAB: the waveform before and after a NICAM stereo chain, with the PPM meter.', wide: true },
        { tip: 'Press B and A while it plays to hear it CLEAN and THROUGH. Your ears are the best meter.' },
      ] },
      { title: 'A voice-over in five steps', blocks: [
        { steps: [
          'Click the VOICE track, then Record voice (or Import a file): it lands at the playhead.',
          'Pick the clip and tick Clean-up (hum, rumble and hiss in the pauses), then an EQ such as Radio voice.',
          'Import an atmosphere onto ATMOS and drag its corner handles for a fade in and out. Clips that overlap on one track crossfade by themselves.',
          'Click the white volume line on the atmosphere to make points, and drag them down under the voice (ducking).',
          'Export: With period sound, MP3 or WAV, at YouTube or Game loudness. Send to EDIT puts it on the EDIT tab\'s sound track.',
        ] },
      ] },
      tour('audio'),
    ],
    boxes: { Session: 'the tracks and the timeline, play, record, the loudness meter', Sound: 'SESSION or the TV SOUND LAB', 'Add sound': 'import files or record your voice', 'Period sound': 'TV or radio sound on the mix or one track', 'Track: VOICE': 'the picked track', 'Library · 857 period sounds': 'the period jingles, idents and beds', Export: 'save without, with or both' },
  },
  music: {
    blurb: 'Make music the simple way: a keyboard, a beat grid, easy sliders and period sounds from 1982-98.',
    before: [
      { title: 'What this tab is for', blocks: [
        { p: 'MUSIC is a small music maker. A tune is a **band** (drums, bass, keys, strings and any you add) playing **blocks** on the Song lanes. Each block is a few bars of notes or beats. Copy a block (Ctrl+C, Ctrl+V) and the copy is **linked**: change one and they all change, until you press Make this one its own.' },
        { pic: 'pics/music.jpg', caption: 'MUSIC: the band on the left, the Song lanes, the notes or beats of the picked block, and the keyboard.', wide: true },
        { tip: 'Pick an Era first: it sets the instruments to what a studio of that year would have had (Linn drums and DX7 in 1985, an M1 in 1990, and so on).' },
      ] },
      { title: 'A theme tune in six steps', blocks: [
        { steps: [
          'Press New, pick an Era and a key. The starter beat and a 2-bar Verse are already there.',
          'Pick the drums block and click beats into the grid (right-click for a soft hit). Space plays it round and round.',
          'Pick the bass block and click notes in (Keep in key greys the wrong ones), or press R and play them on your MIDI keyboard or the computer keys.',
          'Shape each instrument with the easy sliders: Fade in, Sustain, Fade out, Bright, Room, Tape. Or press a preset: Soft, Punchy, Short, Swell, Bright.',
          'Copy blocks along the Song lanes for the chorus and verse, then double-click a lane for a new block.',
          'Send it: To SOUND (as a clip on the MUSIC track), To EDIT, Export MP3 or WAV, or Export MIDI for another program.',
        ] },
      ] },
      tour('music'),
    ],
    boxes: { Music: 'the Song lanes, the notes or beats, and the keyboard', 'Sound of: Drums': 'the picked instrument and its easy sliders', Band: 'your instruments: mute, solo, level', Block: 'the picked block: length, copy, link', Era: 'swap the band for a year\'s machines', 'MIDI keyboard': 'connect your keyboard', 'Send it': 'to SOUND, to EDIT, MP3, WAV or MIDI', Tune: 'new, save, open', History: 'every step, to go back' },
  },
  edit: {
    blurb: 'Cut pictures, captions, paint, effects and sound together, then export the whole programme through the TV Chain look once.',
    before: [
      { title: 'What this tab is for', blocks: [
        { p: 'EDIT is where everything meets. Every other tab can send its work here (**Add to edit**). Lay it out on the timeline, mix and wipe between shots, key captions on top, then export the programme through the TV CHAIN look in the order a real gallery worked.' },
        { tip: 'A single clip exported on its own comes out exactly as the TV CHAIN tab would make it, bit for bit. The editor never changes your pictures.' },
      ] },
      tour('edit'),
    ],
    boxes: { Programme: 'the monitor: Clean or Through the look', Edit: 'new, open and save an edit', 'Bin (everything in this edit)': 'everything you have brought in', Clip: 'the chosen clip\'s settings', Subtitles: 'the subtitle lines and how they look', 'Export through the look': 'the whole programme, through the TV Chain' },
  },
  dve: {
    blurb: '1985-95 digital effects: moves, spins, page turns, cubes, balls, bursts and every mixer wipe, with keyframes.',
    before: [
      { title: 'What this tab is for', blocks: [
        { p: 'DVE copies the **digital video effects** units of the late 80s: the spinning cubes, page turns and flying pictures of every quiz show and sports intro. There is a library of 361 effects to start from, and keyframes to make your own.' },
        { pic: 'pics/dve-pageturn.jpg', caption: 'A page turn from the library, half way through.', wide: true },
        { tip: 'J, K and L play backwards, stop and play forwards, like an edit suite.' },
      ] },
      tour('dve'),
    ],
    boxes: { 'DVE monitor': 'the effect as it plays', 'Effects library': '361 period effects, with favourites', Pictures: 'what goes in the effect (A and B)', Timing: 'length, speed and easing', History: 'undo, step by step', Keyframes: 'make or change your own moves' },
  },
  home: {
    blurb: 'Pixel art to the real limits of 1981-95 home computers: 16-bit graphics and desktop computers, 8-bit computers and the PC.',
    before: [
      { title: 'What this tab is for', blocks: [
        { p: 'COMPUTER is a period paint program for home computers. Pick a machine and its screen mode, and the tab holds you to its rules: the number of colours, attribute clash, HAM, pixel shape. Make screens, sprites, RTS units in 8 directions, tiles and maps, and animations.' },
        { pic: 'pics/home-tiles.jpg', caption: 'A tile map: paint the tiles once, then build the level from them.', wide: true },
        { pic: 'pics/home-templates.jpg', caption: 'Starting templates: tiles, units, a title screen, a sunset.' },
        { tip: 'TV view shows your picture through an RF lead into a home TV, using the TV Chain engine.' },
      ] },
      tour('home'),
    ],
    boxes: { Screen: 'your picture at the machine\'s pixel shape', Machine: 'the computer and its screen mode', Tools: 'draw, line, box, fill, spray…', Colours: 'the palette, within the machine\'s rules', 'Game kit': 'one game\'s 2D art kept together, with its own export', History: 'every step, to go back', Layers: 'picture layers, and a reference picture to trace' },
  },
  print: {
    blurb: '1985-95 prints: minilab 35mm, instant film, newspaper and magazine halftones, posters, photocopies and faxes.',
    before: [
      { title: 'What this tab is for', blocks: [
        { p: 'PRINT LAB makes pictures look printed in the period: a disposable camera\'s print from the chemist, an instant picture, the local paper, a gig poster, a copy of a copy, a fax. Each process is modelled from its real numbers.' },
        { pic: 'pics/print-samples.jpg', caption: 'One picture through six different recipes.', wide: true },
        { tip: 'Start from a Recipe, then change anything. A recipe only sets the controls.' },
      ] },
      { title: 'More film looks (4 Dec 2026)', blocks: [
        { p: 'The 35mm print now knows 66 films: colour negative (consumer, enthusiast, professional, warm, cool, pastel, cheap own-brand), slide film (K-14, E-6, saturated, warm) and black and white (press, tabular, British, German, Eastern Bloc, infrared). Pick one under Camera and film; the line under it says what it was.' },
        { p: 'Film, light and processing: the negative size (110 and Disc are tiny and grainy, 120 is big and smooth), the light it was taken in (bulbs go orange, strip lights green), push processing, and expired film.' },
        { p: 'Slide film prints straight onto dye-bleach or Type R paper, so it keeps any colour cast; Show the slide puts it on a lightbox. Cross-process develops a slide film as a negative for the 90s fashion look.' },
        { p: 'Black and white: lens filters (yellow, orange, red, green) change how colours turn to grey. Printed on: the chemist\'s colour paper, or a darkroom paper (RC, fibre, warm, cool) at grade 0 to 5, toned sepia or selenium, or a lith print.' },
        { tip: 'Use Find to shorten the recipe list, and [ and ] on the picture to step through every recipe.' },
      ] },
      tour('print'),
    ],
    boxes: { 'Print Lab': 'the print (B, A and W for before and after)', Picture: 'open a picture', Process: 'which kind of print', 'Recipes (period looks)': 'whole looks in one click', 'Camera and film': 'the lens, film and grain', 'Minilab print': 'the lab\'s machine and the paper', 'Film, light and processing': 'negative size, light, push, expired, slides and B&W papers' },
  },
  camcorder: {
    blurb: '1985-95 home video cameras: VHS-C, Video8, Hi8, S-VHS-C and early DV, with their autos, shake and on-screen display.',
    before: [
      { title: 'What this tab is for', blocks: [
        { p: 'CAMCORDER turns a picture or video into home video: the camcorder\'s tube or chip, its auto focus hunting, the iris and white balance drifting, hand shake, the tape, and the date stamp and indicators burnt into the picture.' },
        { pic: 'pics/cam-tab.jpg', caption: 'The camcorder\'s on-screen display: the date stamp, the clock and the indicators, each one movable.', wide: true },
        { tip: 'Drag an indicator on the picture to move it, and scroll over it to scale it.' },
      ] },
      tour('camcorder'),
    ],
    boxes: { Camcorder: 'the picture: home TV, viewfinder or signal', Picture: 'open a picture, video or capture', 'Light and exposure': 'how much light, the iris and gain', 'White balance': 'auto drift, indoor and outdoor casts', Focus: 'auto focus hunting', 'Zoom and handling': 'zoom and shake' },
  },
  texture: {
    blurb: 'Texture sheets for your models: paint on the UV sheet or straight onto the FBX, PBR or hand-painted, trims, atlases and era looks.',
    before: [
      { title: 'What this tab is for', blocks: [
        { p: 'TEXTURE is where a model gets its paint. Pick a template (your usual 1024 hand-painted prop sheet, a trim sheet, a tiling wall, a PBR set), load your FBX, then paint on the flat UV sheet on the left or straight onto the model on the right. Each texture set holds all its maps (colour, height, roughness, metal, AO, emission) with layers, and exports them ready for Unity and Blender.' },
        { pic: 'pics/texture-tab.jpg', caption: 'The UV sheet on the left, the model on the right: a stroke painted on the sphere lands on the sheet.', wide: true },
        { tip: 'Not doing PBR? Leave the template on "hand-painted": you get one colour map with the light painted in, and the Hand-painted kit bakes AO, edges and top-down light for you to paint over.' },
      ] },
      tour('texture'),
      { title: 'From Blender to Unity, start to finish', blocks: [
        { steps: [
          'In Blender, unwrap the model and export it as **FBX** (or OBJ / glTF).',
          '**Texture set**: pick a template and size (1024 is your usual), then **New set**.',
          '**Model and UVs**: load the FBX. The UV wires show on the sheet and the model in the light box.',
          '**Hand-painted kit**: Bake AO and Bake edges give you layers to paint over (lower their opacity or mask them).',
          'Pick a brush and paint: on the sheet, or straight on the model (left drag). Right drag turns the model, `Shift` + drag moves the light.',
          '**Export**: pick a preset (Export for Unity, Unreal Engine, glTF, painted colour only…). Bleed fills past the UV edges so no seams show; or keep the alpha.',
          'Drop the folder into Unity. The importer that comes with it sets up the material for you.',
        ] },
        { tip: 'Ctrl + V pastes a picture from Photoshop or the web. Drag its corners to fit it, Enter places it.' },
      ] },
      ...[HELP_SETS, HELP_PAINTED, HELP_LAYERS, HELP_MATERIALS, HELP_GENERATORS, HELP_IMPORT, HELP_BAKE, LIGHTING_HELP, VIEW_HELP, HELP_EXPORT, HELP_DOCKS].map(textureChapter),
    ],
    boxes: { 'Texture set': 'size, maps, bit depth, tiling, save and open', Tools: 'brush, fill, gradient, pick, islands, place', Brush: 'hundreds of brushes in folders, size, opacity, flow, hardness', 'Colour and material': 'the colour and, for PBR, height, roughness and metal the brush lays down', Layers: 'layers, masks, blend modes, adjustments', 'Materials tools': 'smart materials, path, polygon, quick mask, symmetry, levels', 'Import PBR maps and brushes': 'map folders from Painter or ambientCG, brush pictures', Generators: 'bricks, tiles, weave, noise on a new material layer', 'Bake from model': 'AO, curvature, thickness, normal map from a high model', 'Light box': 'the model lit, unlit or PBR, the light you move', 'Model and UVs': 'load your FBX, the UV wires', 'Hand-painted kit': 'bakes to paint over: AO, edges, light, wear', 'Material from a photo': 'turn a photo into a PBR material', 'Trim sheet': 'strips with bevels for trims', 'Atlas packer': 'pack pictures onto one sheet', 'Era look': 'limits of 32-bit, 64-bit and 128-bit consoles, 90s 3D shooters and late-90s 3D cards', Export: 'presets for Unity, glTF and Blender', History: 'every step, click to go back' },
  },
  both: {
    blurb: 'The top bar, the FILE menu, SETTINGS, moving boxes and the keys that work in every tab.',
    before: [
      { title: 'Finding your way', blocks: [
        { p: 'The pink bar at the top is always there. Its buttons switch tabs; FILE, SETTINGS and HELP drop down from it. Every tab is built from the same Windows 98 boxes, so once you know one, you know them all.' },
        { list: ['**Fold a box**: click its title.', '**Move a box**: drag its title, or use « » □ ↗ on it.', '**Its own window**: ↗ puts a box (or this Help) in a window you can drag onto another monitor.', '**Sliders**: − and + step by exactly one; type a number in the box.', '**Hover** over anything to see what it does.'] },
        { tip: 'SETTINGS › Profiles saves your colours and layout under a name, so you can keep one for painting and one for editing.' },
      ] },
      { title: 'SETTINGS › Performance', blocks: [
        { p: 'Open SETTINGS and pick the **Performance** page. Nothing on it changes a picture: only how fast the app works and how much disk it uses.' },
        { rows: [
          ['This computer', 'Your processor, memory and graphics card, as the app sees them.'],
          ['Export threads', 'How many frames an export works on at once (one per processor thread). 0 = automatic: every thread, as memory allows.'],
          ['Memory for exports', 'How much memory exports and the preview may take. 0 = automatic: half the computer\'s memory. Raise it for big jobs on a big machine.'],
          ['Preview cache', 'Memory kept for the TV CHAIN preview\'s stages, so a change only re-runs what follows it. 0 = automatic.'],
          ['Graphics card (TV CHAIN)', 'Run the PAL stages on the graphics card: the same pictures, much faster.'],
          ['Always use the high-performance graphics card', 'Desktop app: makes Windows give the app the fast card. Takes effect after Restart now.'],
          ['Storage and caches', 'Each cache\'s size and where it lives, with Open folder and Empty. Caches never hold your work.'],
          ['Your saved work in the app', 'EDIT, COMPUTER and PAINT LIBRARY work kept inside the app. Delete… asks twice and can\'t be undone.'],
        ] },
        { tip: 'Each window is capped by Chromium at about 4 GB of its own memory, whatever the computer has. The app uses the rest of your memory through its export threads, so raise **Memory for exports** for big jobs.' },
        { p: 'The speed test (frames a second, and where the time goes) is in TV CHAIN › Performance, with a clip open.' },
      ] },
      { title: 'When something goes wrong: the log', blocks: [
        { p: 'The app keeps a log: a plain text diary of what it did (tabs, buttons, exports, FFmpeg) and every problem. When something fails, a red **warning box** pops up at the bottom right and the **LOG** button in the top bar turns red with a count.' },
        { list: ['Press **Save log for Claude…** (on the warning box, or LOG › Logs and problems). It saves one text file, on your Desktop unless you pick somewhere else.', 'Drag that file into your message to Claude and say what you were doing.', 'Or press **Copy** and paste it straight into the message.'] },
        { rows: [
          ['Warning boxes', 'A tab\'s own problem closes by itself after 15 seconds (it is also in the tab\'s status line). Crashes, stuck exports and errors stay until you close them.'],
          ['Stuck exports', 'An export with no new picture for 2 minutes, or FFmpeg not answering, gets a warning: press Cancel in the tab, then save the log.'],
          ['After a crash', 'If the app didn\'t close normally last time, it says so when it opens; Save log for Claude includes that session too.'],
          ['Pop up a warning when a tab reports a problem', 'Untick it to keep a tab\'s problems in its status line only (they are still logged).'],
          ['Write the buttons I press…', 'So the log shows the steps that led to a problem. What you type is never written.'],
          ['Open logs folder', 'The newest 20 sessions, one file each.'],
        ] },
        { tip: 'The log never holds your Windows user name, the computer\'s name or email addresses, and nothing is sent anywhere: it stays on your PC until you send it.' },
      ] },
    ],
  },
};
