// The landing page's words (3 Dec 2026): what's new, the "Did you know?" tips and each tab's tile. Plain text: add a
// line to NEWS when something new lands (the newest first; a tab named here in the last 2 days gets a NEW sticker).
import type { HelpTab } from '../help/shortcuts';
import { TABS } from '../ui/tabs';

export interface News { date: string; tab?: HelpTab; text: string }
export const NEWS: News[] = [
  { date: '2026-12-04', text: 'Task groups on the bar (GRAPHICS, GAME ART, LOOKS, SOUND, EDIT), HOME is now START, HOME COMPUTER is now COMPUTER, Ctrl+Page Down and Up change tab' },
  { date: '2026-12-04', text: 'LOG button: warning boxes when something fails, and Save log for Claude' },
  { date: '2026-12-04', tab: 'print', text: 'PRINT LAB: 103 new film looks: slides, darkroom B&W, toning, infrared, 110 and Disc' },
  { date: '2026-12-04', tab: 'texture', text: 'TEXTURE tab: paint your FBX models in 3D, PBR maps, trim sheets, atlases, era looks' },
  { date: '2026-12-04', tab: 'music', text: 'MUSIC tab: a keyboard, beat grid and easy sliders for period tunes' },
  { date: '2026-12-04', tab: 'audio', text: 'SOUND: layer voice-overs, atmospheres and effects; period sound on or off' },
  { date: '2026-12-03', text: 'HOME page, HELP manuals with a folder per tab, and SETTINGS profiles' },
  { date: '2026-12-03', tab: 'paint', text: 'PAINT: layers, History, zoom, fills and gradients' },
  { date: '2026-12-03', tab: 'edit', text: 'EDIT: drag a caption to set its length' },
  { date: '2026-12-03', tab: 'dve', text: 'DVE: thumbnails, favourites, motion paths, 92 new effects' },
  { date: '2026-12-02', tab: 'camcorder', text: 'CAMCORDER tab: 25 on-screen indicators, live display for Unity' },
  { date: '2026-12-02', tab: 'audio', text: 'AUDIO: radio and an 857-sound period music library' },
  { date: '2026-12-02', tab: 'print', text: 'PRINT LAB: minilab prints, instant pictures, halftones and faxes' },
];

export const TIPS: string[] = [
  '**Every slider has − and + buttons.** Click them for one exact step, or type a number in the box.',
  'Press `F1` in any tab and HELP opens at that tab\'s manual. **Own window** puts it on your other monitor.',
  'In PAINT, `[` and `]` change the brush size, and `1` to `5` pick the five set sizes.',
  'Drag any box by its title to dock it on the left, float it, or give it a window of its own.',
  'SETTINGS › **Profiles** keeps your colours and box layout under a name: one for painting, one for editing.',
  'In the TV CHAIN, click the picture, then `B`, `A` and `W` show before, after and the wipe.',
  'Every tab can send its work to EDIT with **Add to edit**, then the whole programme goes through the TV look once.',
  'In DVE, `J`, `K` and `L` play backwards, stop and play forwards, like an edit suite.',
  'CAPTION refuses what the real machine couldn\'t do, and the line under the picture says why.',
  'In PAINT, hold the pen on one of your pots to fill it with the colour you are painting with.',
  '`Ctrl + Shift + B` shows your project folder full screen, with previews.',
  'In TEXTURE, load your FBX and paint straight onto the model. `Shift` + drag moves the light.',
  'In COMPUTER, **TV view** shows your pixel art through an RF lead into a 1980s telly.',
];

const TILE_TEXT: { tab: Exclude<HelpTab, 'both'>; text: string }[] = [
  { tab: 'caption', text: 'Captions, straps, rolls and crawls on the character generator' },
  { tab: 'paint', text: 'Paint, airbrush, stencils and layers on the paint system' },
  { tab: 'chain', text: 'Run pictures and video through a 1985-95 TV chain' },
  { tab: 'audio', text: 'Layer voice, atmospheres and effects; try TV and radio sound' },
  { tab: 'music', text: 'Make period music with a keyboard, beats and easy sliders' },
  { tab: 'edit', text: 'Cut it all together and export the programme' },
  { tab: 'dve', text: 'Spins, page turns, cubes and every wipe' },
  { tab: 'home', text: 'Pixel art to real 8-bit and 16-bit computer limits' },
  { tab: 'print', text: 'Minilab prints, instant pictures, halftones, faxes' },
  { tab: 'camcorder', text: 'Home video, date stamps and viewfinder displays' },
  { tab: 'texture', text: 'Texture sheets, trims and atlases: paint on your models' },
];

/** One tile per tab, in the tab bar's order. */
export const TILES = [...TILE_TEXT].sort((a, b) => TABS.findIndex((t) => t.id === a.tab) - TABS.findIndex((t) => t.id === b.tab));
