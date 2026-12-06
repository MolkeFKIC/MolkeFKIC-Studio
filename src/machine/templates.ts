// Starter caption pages in the styles seen on British, Irish and American television, 1985-1995.
// Each one is an ordinary page: load it, then type over it and change anything.
// They are built only from what the app's machine can do (its fonts, the eight colours, edging, zones, rolls and
// crawls) plus vision mixer boxes, so they stay true to the hardware. The notes say what each style imitates and
// how sure we are: these are typical layouts, not copies of any one station's graphics.
import { Page, Row, newPage, newRow, layout, Box } from './page';
import { H, TITLE_SAFE, W } from './raster';
import { newMotion } from './motion';
import { Chip } from './fonts';

export interface Template { id: string; name: string; note: string; make: () => Page }

const RED = 0, BLUE = 2, CYAN = 3, YELLOW = 5, BLACK = 6, WHITE = 7, GREEN = 4, MAGENTA = 1;

type RowOpts = Partial<Omit<Row, 'cells'>>;
function row(text: string, chip: number, colour: number, o: RowOpts = {}): Row {
  return { ...newRow(), ...o, cells: [...text].map((ch) => ({ ch, chip, colour })) };
}
function page(chips: (Chip | null)[], rows: Row[], o: Partial<Page> = {}): Page {
  const p = newPage();
  while (chips.length < 4) chips.push(null);
  return { ...p, chips, rows, ...o };
}
/** Put the block's last row on the bottom of the safe title area (auto lower third). */
function lowerThird(p: Page, lift = 0) {
  const l = layout(p); const last = l[l.length - 1];
  p.top += TITLE_SAFE.y1 - lift - (last.y + last.size);
  return p;
}
/** A vision mixer box behind rows a..b, with margins (lines, steps). */
function boxBehind(p: Page, a: number, b: number, colour: number, py = 8, px = 30, fixedX?: [number, number]): Box {
  const l = layout(p);
  const x0 = fixedX ? fixedX[0] : Math.min(...l.slice(a, b + 1).map((r) => r.x0)) - px;
  const x1 = fixedX ? fixedX[1] : Math.max(...l.slice(a, b + 1).map((r) => r.x0 + r.width)) + px;
  return { x0: Math.max(0, x0), x1: Math.min(W - 1, x1), y0: Math.max(0, l[a].y - py), y1: Math.min(H - 1, l[b].y + l[b].size + py), colour };
}
const tabs = (...xs: number[]) => xs;

export const TEMPLATES: Template[] = [
  {
    id: 'strap-box', name: 'Name strap on a box',
    note: 'The most common late-80s news and current affairs caption in Britain and Ireland: the name in bold sans, the job or place smaller underneath, white on a coloured box laid by the vision mixer, ranged left in the lower third.',
    make: () => {
      const p = page([{ face: 'univers-bold', size: 34 }, { face: 'univers-bold', size: 24 }],
        [row('Mary O\'Sullivan', 0, WHITE, { align: 'left' }), row('Councillor, Ballinasloe', 1, YELLOW, { align: 'left', gapAbove: 2 })],
        { lineSpacing: 6, keyColour: BLACK });
      lowerThird(p, 10);
      p.boxes = [boxBehind(p, 0, 1, BLUE, 10, 34)];
      return p;
    },
  },
  {
    id: 'strap-edged', name: 'Name strap, edged (no box)',
    note: 'Before boxes became usual, and on most American stations through the 80s: white letters with a black edge or drop shadow straight over the picture, so they read on any background. Centred or ranged left.',
    make: () => lowerThird(page([{ face: 'helvetica-bold', size: 34 }, { face: 'helvetica-bold', size: 28 }],
      [row('JOHN MURPHY', 0, WHITE, { align: 'left', edge: 'drop', edgeSize: 3 }),
        row('Farmer, Co. Roscommon', 1, WHITE, { align: 'left', edge: 'drop', edgeSize: 2 })],
      { lineSpacing: 8, keyColour: BLACK })),
  },
  {
    id: 'strap-band', name: 'Strap on a full-width band',
    note: 'The generator\'s own way to back a caption: a band of colour across the whole width, set by scan line (the machine could not colour part of a line). Common on regional and local stations.',
    make: () => {
      const p = lowerThird(page([{ face: 'franklin-gothic', size: 34 }, { face: 'franklin-gothic', size: 24 }],
        [row('Seán Kelly', 0, WHITE, { align: 'left' }), row('Reporting from Athlone', 1, CYAN, { align: 'left' })],
        { lineSpacing: 6, keyColour: BLACK }), 12);
      const l = layout(p);
      p.zones = [{ from: l[0].y - 10, to: l[1].y + l[1].size + 10, colour: BLUE }];
      return p;
    },
  },
  {
    id: 'location', name: 'Location caption (top left)',
    note: 'A place name (and often "LIVE") in the top left corner, edged, used on news reports and outside broadcasts.',
    make: () => page([{ face: 'helvetica-bold', size: 28 }, { face: 'helvetica-bold', size: 24 }],
      [row('LIVE', 1, YELLOW, { align: 'left', edge: 'drop', edgeSize: 2 }), row('DUBLIN', 0, WHITE, { align: 'left', edge: 'drop', edgeSize: 2 })],
      { lineSpacing: 4, keyColour: BLACK, top: TITLE_SAFE.y0 }),
  },
  {
    id: 'title', name: 'Programme title',
    note: 'A big centred title with a deep drop shadow, often in a heavy or geometric face (square slab, square extended, geometric bold), with a smaller line for the episode or presenter.',
    make: () => {
      const p = page([{ face: 'city-bold', size: 64 }, { face: 'futura-bold', size: 28 }],
        [row('STUDIO', 0, YELLOW, { edge: 'drop', edgeSize: 5, edgePos: 'dr' }), row('Live from the Pub', 1, WHITE, { edge: 'drop', edgeSize: 3, gapAbove: 10 })],
        { keyColour: BLACK });
      const l = layout(p); const last = l[l.length - 1];
      p.top = Math.round((H - (last.y + last.size - l[0].y)) / 2);
      return p;
    },
  },
  {
    id: 'credits', name: 'End credits roll',
    note: 'Centred credits rolling up: the job small (often in capitals), the name larger beneath it, spaced in groups. Ends on the production company or station.',
    make: () => {
      const job = (t: string) => row(t, 1, WHITE, { gapAbove: 22 });
      const name = (t: string) => row(t, 0, WHITE, { gapAbove: 2 });
      const p = page([{ face: 'times-bold', size: 34 }, { face: 'times-roman', size: 22 }],
        [job('PRESENTED BY'), name('Bríd Ní Cheallaigh'), job('PRODUCER'), name('Declan Walsh'), job('VISION MIXER'), name('Pat Doyle'),
          job('CAPTIONS'), name('Aoife Fitzgerald'), job('DIRECTOR'), name('Úna Brennan'), row('© MCMXCI', 1, WHITE, { gapAbove: 40 })],
        { lineSpacing: 4, top: TITLE_SAFE.y0, motion: { ...newMotion(), kind: 'roll', dir: 'up', rate: 2, mask: 'blanking' } });
      return p;
    },
  },
  {
    id: 'results', name: 'Sports results table',
    note: 'Teams and scores lined up on tab stops in the tabular face (every figure the same width), on bands of colour, with a heading. Used for football results and league tables.',
    make: () => {
      const r = (h: string, a: string, sc: string, colour = WHITE) => row(`${h}\t${sc}\t${a}`, 0, colour, { align: 'left' });
      const p = page([{ face: 'standard-bold', size: 28 }, { face: 'helvetica-condensed', size: 34 }],
        [row('LEAGUE RESULTS', 1, YELLOW, { align: 'centre' }),
          r('Athlone Town', 'Sligo Rovers', '2-1'), r('Shamrock Rovers', 'Derry City', '0-0'),
          r('Bohemians', 'Cork City', '3-2'), r('Dundalk', 'St Patrick\'s Ath.', '1-1')],
        { lineSpacing: 10, tabs: tabs(770, 930, 1100, 1200, 1250, 1300, 1350, 1400, 1420, 1450), keyColour: null, top: 150 });
      const l = layout(p);
      p.zones = [{ from: l[0].y - 12, to: l[0].y + l[0].size + 8, colour: RED },
        { from: l[1].y - 8, to: l[4].y + l[4].size + 10, colour: BLUE }];
      return p;
    },
  },
  {
    id: 'weather', name: 'Weather temperatures',
    note: 'Town names and temperatures in two columns on a blue background, tabbed, figures in yellow. Usually laid over a map from the paint system.',
    make: () => {
      const r = (t: string, c: string) => ({ ...row(t + '\t', 0, WHITE, { align: 'left' }), cells: [...[...t].map((ch) => ({ ch, chip: 0, colour: WHITE })), { ch: '\t', chip: 0, colour: WHITE }, ...[...c].map((ch) => ({ ch, chip: 1, colour: YELLOW }))] });
      return page([{ face: 'helvetica-bold', size: 34 }, { face: 'standard-bold', size: 28 }],
        [row('TODAY\'S TEMPERATURES', 0, YELLOW, { align: 'centre' }), r('Dublin', '14°'), r('Cork', '16°'), r('Galway', '12°'), r('Sligo', '11°')],
        { background: BLUE, lineSpacing: 14, tabs: tabs(900, 1100, 1200, 1250, 1300, 1350, 1400, 1420, 1440, 1460), top: 120 });
    },
  },
  {
    id: 'ticker', name: 'Newsflash crawl',
    note: 'A line of text crawling right to left along a red band at the bottom of the screen, for breaking news, school closures or snow warnings.',
    make: () => {
      const p = page([{ face: 'helvetica-bold', size: 28 }],
        [row('NEWSFLASH  ...  Heavy snow in the midlands: all schools in Co. Westmeath closed tomorrow  ...', 0, WHITE, { align: 'left' })],
        { keyColour: BLACK, top: TITLE_SAFE.y1 - 34, motion: { ...newMotion(), kind: 'crawl', dir: 'left', rate: 3, mask: 'blanking' } });
      p.zones = [{ from: TITLE_SAFE.y1 - 42, to: TITLE_SAFE.y1 + 4, colour: RED }];
      return p;
    },
  },
  {
    id: 'phone', name: 'Phone-in / competition',
    note: 'A number or address big and centred, yellow on blue, for appeals, phone-ins and competitions. Often with a flashing line.',
    make: () => {
      const p = page([{ face: 'helvetica-bold', size: 44 }, { face: 'helvetica-bold', size: 28 }],
        [row('PHONE NOW', 1, WHITE), row('(01) 555 0199', 0, YELLOW, { gapAbove: 8 }), row('Lines open until midnight', 1, WHITE, { gapAbove: 8 })],
        { background: BLUE });
      p.rows[0].cells.forEach((c) => { c.flash = true; });
      const l = layout(p); const last = l[l.length - 1];
      p.top = Math.round((H - (last.y + last.size - l[0].y)) / 2);
      return p;
    },
  },
  {
    id: 'closedown', name: 'Closedown / service notice',
    note: 'Plain centred text on a coloured page for the end of the night, a fault ("We are experiencing technical difficulties") or a programme change.',
    make: () => {
      const p = page([{ face: 'helvetica-bold', size: 34 }, { face: 'helvetica-bold', size: 24 }],
        [row('NORMAL SERVICE', 0, WHITE), row('WILL BE RESUMED', 0, WHITE), row('AS SOON AS POSSIBLE', 0, WHITE),
          row('We apologise for the interruption', 1, CYAN, { gapAbove: 20 })],
        { background: BLUE, lineSpacing: 10 });
      const l = layout(p); const last = l[l.length - 1];
      p.top = Math.round((H - (last.y + last.size - l[0].y)) / 2);
      return p;
    },
  },
  {
    id: 'election', name: 'Election count',
    note: 'Candidate, party and votes on tab stops, each line on its own band, the elected candidate in yellow. Count centres used the same layout for every count.',
    make: () => {
      const r = (n: string, pty: string, v: string, colour = WHITE) => row(`${n}\t${pty}\t${v}`, 0, colour, { align: 'left' });
      const p = page([{ face: 'helvetica-condensed', size: 28 }, { face: 'helvetica-bold', size: 34 }],
        [row('GALWAY WEST  COUNT 3', 1, WHITE, { align: 'centre' }),
          r('Ó Briain, T.', 'Ind', '9,214', YELLOW), r('Kenny, M.', 'Ind', '7,850'), r('Doherty, C.', 'Ind', '6,102'), r('Mulligan, R.', 'Ind', '5,377')],
        { lineSpacing: 12, tabs: tabs(780, 1000, 1200, 1250, 1300, 1350, 1400, 1420, 1440, 1460), top: 130, background: BLACK });
      const l = layout(p);
      p.zones = [{ from: l[0].y - 12, to: l[0].y + l[0].size + 8, colour: MAGENTA }];
      p.boxes = [1, 2, 3, 4].map((i) => boxBehind(p, i, i, i === 1 ? GREEN : BLUE, 4, 0, [TITLE_SAFE.x0 - 20, TITLE_SAFE.x1 + 20]));
      return p;
    },
  },
];
