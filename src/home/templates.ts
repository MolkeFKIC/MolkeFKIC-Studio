// HOME COMPUTER tab: starter templates. All are our own designs, drawn here by code (no copied game art): a title
// screen with a colour-cycled stripe, an RTS terrain tile set and map, an infantry unit and a tank in 8 directions,
// an explosion, a VGA strategy-game interface, an 8-bit loading screen, a C64 multicolour landscape, a mouse pointer.
import { Mode, modeById, defaultRegisters } from './machines';
import { Project, Frame, newProject, blankFrame } from './picture';
import { Ctx, dab, line, rect, ellipse, gradient, text, textWidth, seeded } from './draw';
import { convert } from './convert';

export interface Template { id: string; label: string; help: string; make(): Project }

const ctxOf = (p: Project, mo: Mode, f: Frame): Ctx => ({ p, mo, f, size: 1, round: false, mirrorX: false, mirrorY: false });
function start(modeId: string, make: Project['make'], w?: number, h?: number, regs?: number[]): { p: Project; mo: Mode } {
  const mo = modeById(modeId);
  const p = newProject(mo, make, w ?? mo.w, h ?? mo.h, regs ?? defaultRegisters(mo));
  return { p, mo };
}
/** 12-bit Amiga colours from 3-digit hex. */
const a12 = (s: string) => parseInt(s, 16);

// The shared RTS palette (Amiga low res, 32 registers): 0 see-through/black, terrain, team colours 24-27, water 20-23
const RTS = ['000', '111', '333', '555', '777', 'AAA', '242', '363', '484', '6A5', '532', '743', '965', 'CB8', 'DC9', 'FFF',
  'FC9', 'C86', '420', '864', '036', '147', '25A', '48C', '139', '35C', '69F', 'BDF', 'F42', 'FA2', 'FF6', '8B4'].map(a12);

function terrainTile(c: Ctx, kind: number, rnd: () => number) {
  const { p } = c;
  const speck = (base: number, alt: number[], n: number) => { rect(c, 0, 0, p.w - 1, p.h - 1, base, true); for (let k = 0; k < n; k++) dab(c, Math.floor(rnd() * p.w), Math.floor(rnd() * p.h), alt[k % alt.length]); };
  const water = () => { for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) dab(c, x, y, 20 + ((x + y * 2 + ((x * 7) % 3)) >> 2) % 4); };
  switch (kind) {
    case 0: speck(7, [6, 8], 40); break;                                               // grass
    case 1: speck(7, [6, 8], 30); for (let k = 0; k < 6; k++) dab(c, Math.floor(rnd() * 16), Math.floor(rnd() * 16), [15, 30, 28][k % 3]); break; // flowers
    case 2: speck(11, [10, 12], 50); break;                                            // dirt
    case 3: speck(13, [14, 12], 30); break;                                            // sand
    case 4: water(); break;                                                            // water (cycles)
    case 5: water(); for (let x = 0; x < 16; x++) { const e = 6 + Math.round(2 * Math.sin(x * 0.8)); line(c, x, 0, x, e, 7); dab(c, x, e + 1, 13); } break; // shore
    case 6: speck(3, [2, 4], 30); ellipse(c, 2, 3, 13, 13, 4, true); ellipse(c, 4, 4, 10, 9, 5, true); line(c, 3, 12, 12, 12, 1); break; // rock
    case 7: speck(7, [6, 8], 20); rect(c, 0, 4, 15, 11, 3, true); for (let x = 1; x < 16; x += 4) line(c, x, 8, x + 1, 8, 13); break; // road across
    case 8: speck(7, [6, 8], 20); rect(c, 4, 0, 11, 15, 3, true); for (let y = 1; y < 16; y += 4) line(c, 8, y, 8, y + 1, 13); break; // road down
    case 9: speck(7, [6, 8], 30); ellipse(c, 3, 9, 13, 14, 1, true); rect(c, 7, 9, 8, 13, 18, true); ellipse(c, 2, 1, 13, 11, 6, true); ellipse(c, 4, 2, 10, 8, 8, true); dab(c, 6, 3, 31); break; // tree
    case 10: water(); rect(c, 0, 4, 15, 11, 17, true); for (let x = 0; x < 16; x += 3) line(c, x, 4, x, 11, 18); line(c, 0, 4, 15, 4, 16); break; // bridge
    case 11: speck(11, [10, 12], 40); ellipse(c, 2, 3, 13, 12, 18, true); ellipse(c, 4, 5, 11, 10, 1, true); break; // crater
  }
}

function rot(dx: number, dy: number, a: number): [number, number] { const s = Math.sin(a), c = Math.cos(a); return [dx * c - dy * s, dx * s + dy * c]; }

export const TEMPLATES: Template[] = [
  {
    id: 'title', label: 'Title screen with a cycling stripe (16-bit graphics computer, 32 colours)',
    help: 'A sunset title page: dithered sky bands, mountains, a chequered floor, your title in big letters and a rainbow stripe that moves by colour cycling (no pixels change, only the colour registers).',
    make() {
      const sky = ['000', '102', '204', '306', '508', '70A', 'A0A', 'C08', 'E06', 'F40', 'F70', 'FA0'];
      const regs = ['000', 'FFF', '213', 'FD4', '546', '324', '889', '444', '0AF', '05A', '202', 'F0F', '666', 'CCC', '888', 'EEE',
        ...sky, 'F00', 'FF0', '0F0', '0FF'].map(a12);
      const { p, mo } = start('ocs-lo', 'screen', undefined, undefined, regs);
      p.name = 'Title screen'; const f = p.frames[0], c = ctxOf(p, mo, f);
      gradient(c, 0, 0, 319, 159, Array.from({ length: 12 }, (_, k) => 16 + k), false);
      ellipse(c, 130, 110, 190, 170, 3, true);
      const rnd = seeded(7);
      let hgt = 135; for (let x = 0; x < 320; x++) { hgt += Math.round((rnd() - 0.5) * 4); hgt = Math.max(118, Math.min(150, hgt)); line(c, x, hgt, x, 159, 2); }
      for (let y = 160; y < 256; y++) {
        const z = 40 / (y - 150), row = Math.floor(z * 8);
        for (let x = 0; x < 320; x++) { const u = Math.floor(((x - 160) * z) / 4 + 1000); dab(c, x, y, ((u + row) & 1) ? 8 : 9); }
      }
      const title = 'YOUR TITLE';
      text(c, title, Math.round(160 - textWidth(title, 3) / 2), 24, 1, 3, 10);
      for (let x = 0; x < 320; x++) for (let y = 62; y < 66; y++) dab(c, x, y, 28 + ((x >> 3) % 4));
      const sub = 'PRESS FIRE TO START';
      text(c, sub, Math.round(160 - textWidth(sub, 1) / 2), 228, 13, 1, 10);
      p.cycles = [{ lo: 28, hi: 31, rate: 8, on: true, reverse: false }, { lo: 16, hi: 27, rate: 0, on: false, reverse: false }];
      return p;
    },
  },
  {
    id: 'tiles', label: 'RTS terrain tiles 16 x 16 and a map (16-bit graphics computer, 32 colours)',
    help: 'Twelve terrain tiles (grass, flowers, dirt, sand, water, shore, rock, roads, tree, bridge, crater) and a 20 x 12 map. The water uses colour cycling (registers 20 to 23), the way strategy games of the time made water move for free.',
    make() {
      const { p, mo } = start('ocs-lo', 'tiles', 16, 16, RTS.slice());
      p.name = 'Terrain'; p.transparent0 = false; p.frames = [];
      for (let k = 0; k < 12; k++) { const f = blankFrame(p, mo); terrainTile(ctxOf(p, mo, f), k, seeded(100 + k)); p.frames.push(f); }
      p.cycles = [{ lo: 20, hi: 23, rate: 4, on: true, reverse: false }];
      const m = p.map!, rnd = seeded(5);
      for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) {
        let t = rnd() < 0.12 ? 1 : 0;
        if (i >= 12 && i <= 13) t = 4; else if (i === 11) t = 3; else if (i === 14) t = 3;
        if (j === 6) t = i >= 12 && i <= 13 ? 10 : 7;
        if (t === 0 && rnd() < 0.08) t = 9;
        if (t === 0 && i < 6 && j > 8 && rnd() < 0.3) t = 6;
        if (t === 0 && i > 15 && j < 4) t = 2;
        m.tiles[j * m.w + i] = t;
      }
      m.tiles[2 * m.w + 4] = 11;
      return p;
    },
  },
  {
    id: 'infantry', label: 'RTS infantry unit 16 x 16, 8 directions x 4 walk frames',
    help: 'A top-down soldier walking, in 8 directions (N, NE, E ... NW: one row of the sprite sheet each). Team colours are registers 24 to 27: change them to make another side. Colour 0 is see-through.',
    make() {
      const { p, mo } = start('ocs-lo', 'unit', 16, 16, RTS.slice());
      p.name = 'Infantry'; p.dirs = 8; p.frames = []; p.hold = 6; p.pivot = { x: 0.5, y: 0.5 };
      for (let d = 0; d < 8; d++) for (let fr = 0; fr < 4; fr++) {
        const f = blankFrame(p, mo), c = ctxOf(p, mo, f), a = d * Math.PI / 4, cx = 7.5, cy = 7.5;
        const at = (dx: number, dy: number): [number, number] => { const [x, y] = rot(dx, dy, a); return [Math.round(cx + x), Math.round(cy + y)]; };
        const step = [0, 1.5, 0, -1.5][fr];
        ellipse(c, 5, 10, 11, 13, 1, true);                                   // shadow on the ground
        for (const [side, st] of [[-1.5, step], [1.5, -step]]) { const [x, y] = at(side, st + 1.5); dab(c, x, y, 18); } // boots
        const [bx, by] = at(0, 0.5); ellipse(c, bx - 2, by - 2, bx + 2, by + 1, 25, true); dab(c, bx - 1, by - 1, 26); // body (team)
        const [gx, gy] = at(1.5, -1), [tx, ty] = at(1.5, -5); line(c, gx, gy, tx, ty, 2);  // rifle
        const [hx, hy] = at(0, -0.5); ellipse(c, hx - 1, hy - 1, hx + 1, hy + 1, 24, true); dab(c, hx, hy, 16); // helmet
        p.frames.push(f);
      }
      return p;
    },
  },
  {
    id: 'tank', label: 'RTS tank 24 x 24, 8 directions x 2 track frames',
    help: 'A top-down tank: tracks that move between the two frames, hull and turret in team colours (registers 24 to 27).',
    make() {
      const { p, mo } = start('ocs-lo', 'unit', 24, 24, RTS.slice());
      p.name = 'Tank'; p.dirs = 8; p.frames = []; p.hold = 4; p.pivot = { x: 0.5, y: 0.5 };
      for (let d = 0; d < 8; d++) for (let fr = 0; fr < 2; fr++) {
        const f = blankFrame(p, mo), c = ctxOf(p, mo, f), a = d * Math.PI / 4, cx = 11.5, cy = 11.5;
        for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
          const [u, v] = rot(x - cx, y - cy, -a);
          if (Math.abs(u) <= 7.5 && Math.abs(v) <= 9.5) {
            const track = Math.abs(u) > 5;
            const pen = track ? ((Math.floor(v + 10 + fr) & 1) ? 1 : 3) : (Math.abs(u) > 4.2 || Math.abs(v) > 8.5 ? 24 : (v < -6 ? 26 : 25));
            dab(c, x, y, pen);
          } else if (Math.abs(u + 1) <= 8 && Math.abs(v - 1) <= 10 && u > 6) dab(c, x, y, 1); // shadow side
        }
        ellipse(c, 8, 8, 15, 15, 24, true); ellipse(c, 9, 9, 14, 14, 26, true);
        const [ex, ey] = rot(0, -11, a); line(c, Math.round(cx), Math.round(cy), Math.round(cx + ex), Math.round(cy + ey), 2);
        p.frames.push(f);
      }
      return p;
    },
  },
  {
    id: 'explosion', label: 'Explosion 32 x 32, 8 frames',
    help: 'A dithered fireball that grows and turns to smoke. Play it, or add it to the edit as a keyed graphic.',
    make() {
      const { p, mo } = start('ocs-lo', 'unit', 32, 32, RTS.slice());
      p.name = 'Explosion'; p.dirs = 1; p.frames = []; p.hold = 3;
      const rnd = seeded(11);
      for (let k = 0; k < 8; k++) {
        const f = blankFrame(p, mo), c = ctxOf(p, mo, f), R = 3 + k * 1.8, fade = k / 7;
        for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
          const d = Math.hypot(x - 15.5, y - 15.5) + (rnd() - 0.5) * 3;
          if (d > R) continue;
          const t = d / R + fade * 0.9 + (((x ^ y) & 1) ? 0.08 : 0);
          const pen = t < 0.3 ? 15 : t < 0.55 ? 30 : t < 0.8 ? 29 : t < 1.05 ? 28 : t < 1.3 ? 3 : 2;
          if (fade > 0.6 && ((x + y + k) & 1) && t > 1.1) continue;
          dab(c, x, y, pen);
        }
        p.frames.push(f);
      }
      return p;
    },
  },
  {
    id: 'vga-ui', label: 'Strategy game screen (PC VGA, 256 colours)',
    help: 'A 320 x 200 mode 13h screen with the VGA\'s own default colours: a map view and a bevelled side panel with a mini map, buttons and money. Swap in your own tiles and words.',
    make() {
      const { p, mo } = start('vga-13h', 'screen');
      p.name = 'VGA strategy screen'; p.transparent0 = false;
      const f = p.frames[0], c = ctxOf(p, mo, f), rnd = seeded(3);
      // default VGA colours: 2 green, 6 brown, 16-31 greys, 120 dark green (cycle 4), 48 green, 52 cyan, 4 red, 14 yellow
      for (let y = 0; y < 200; y++) for (let x = 0; x < 240; x++) dab(c, x, y, rnd() < 0.2 ? 120 : rnd() < 0.5 ? 2 : 192);
      ellipse(c, 150, -20, 240, 90, 1, true); ellipse(c, 160, -10, 230, 70, 104, true);
      line(c, 0, 120, 239, 140, 6); line(c, 0, 121, 239, 141, 6); line(c, 0, 122, 239, 142, 114);
      for (let k = 0; k < 14; k++) { const x = Math.floor(rnd() * 140), y = Math.floor(rnd() * 100) + 10; ellipse(c, x, y, x + 9, y + 9, 192, true); ellipse(c, x + 2, y + 1, x + 7, y + 6, 2, true); }
      rect(c, 40, 150, 70, 175, 23, true); rect(c, 40, 150, 70, 150, 28, false); line(c, 70, 150, 70, 175, 18); line(c, 40, 175, 70, 175, 18);
      rect(c, 240, 0, 319, 199, 24, true); line(c, 240, 0, 240, 199, 31); line(c, 241, 0, 241, 199, 28);
      const bevel = (x0: number, y0: number, x1: number, y1: number, up: boolean) => { rect(c, x0, y0, x1, y1, 24, true); line(c, x0, y0, x1, y0, up ? 30 : 18); line(c, x0, y0, x0, y1, up ? 30 : 18); line(c, x1, y0, x1, y1, up ? 18 : 30); line(c, x0, y1, x1, y1, up ? 18 : 30); };
      bevel(246, 6, 313, 73, false); rect(c, 247, 7, 312, 72, 2, true); rect(c, 290, 7, 300, 72, 1, true); rect(c, 255, 30, 262, 37, 40, true); rect(c, 280, 55, 284, 59, 4, true); rect(c, 247, 7, 270, 25, 6, true); rect(c, 262, 52, 278, 66, 15, false);
      ['BUILD', 'UNITS', 'MAP', 'MENU'].forEach((w, k) => { const y = 82 + k * 22; bevel(250, y, 309, y + 17, true); text(c, w, Math.round(280 - textWidth(w, 1) / 2), y + 4, 16, 1, null); });
      text(c, '$ 2500', 252, 182, 14, 1, 16);
      return p;
    },
  },
  {
    id: 'zx', label: 'Loading screen (8-bit attribute computer, attribute clash)',
    help: 'A night scene in 8 x 8 cells with two colours each: a cottage with lit windows under a moon. Paint over the edges of shapes and watch the clash happen, as it did.',
    make() {
      const { p, mo } = start('zx', 'screen');
      p.name = 'Loading screen'; p.border = 1; p.transparent0 = false;
      const f = p.frames[0], c = ctxOf(p, mo, f);
      for (let cell = 0; cell < 32 * 24; cell++) { const row = Math.floor(cell / 32); f.cells![cell * 2] = row < 16 ? 1 : 4; f.cells![cell * 2 + 1] = 0; }
      const rnd = seeded(9);
      for (let k = 0; k < 60; k++) { const x = Math.floor(rnd() * 256), y = Math.floor(rnd() * 110); dab(c, x, y, 15); }
      ellipse(c, 196, 16, 228, 48, 14, true); ellipse(c, 204, 14, 236, 44, 1, true);
      let h = 120; for (let x = 0; x < 256; x++) { h += Math.round((rnd() - 0.5) * 3); h = Math.max(110, Math.min(128, h)); line(c, x, h, x, 127, 0); }
      rect(c, 64, 96, 160, 150, 7, true); for (let x = 56; x <= 168; x++) { const t = Math.abs(x - 112) / 56; line(c, x, Math.round(72 + t * 24), x, 96, 2); }
      rect(c, 80, 112, 95, 127, 14, true); rect(c, 128, 112, 143, 127, 14, true); rect(c, 104, 120, 119, 150, 2, true); rect(c, 136, 64, 143, 80, 0, true);
      const msg = 'STUDIO  1987';
      text(c, msg, Math.round(128 - textWidth(msg, 1) / 2), 172, 15, 1, null);
      return p;
    },
  },
  {
    id: 'c64', label: 'Multicolour landscape (8-bit sprite computer, converted from a painting)',
    help: 'A soft painted landscape made by code, then converted to the 8-bit sprite computer\'s 160 x 200 multicolour mode with ordered dithering: background + 3 colours in every 4 x 8 cell. Shows what the picture import does.',
    make() {
      const { p, mo } = start('c64-multi', 'screen');
      p.name = 'Multicolour landscape'; p.regs = [6]; p.transparent0 = false; p.border = 14;
      const img = new ImageData(160, 200), d = img.data;
      for (let y = 0; y < 200; y++) for (let x = 0; x < 160; x++) {
        const i = (y * 160 + x) * 4, hill = 120 + 18 * Math.sin(x / 17) + 8 * Math.sin(x / 5.3), sun = Math.hypot((x - 110) * 2, y - 70) < 22;
        let r: number, g: number, b: number;
        if (sun) { r = 250; g = 230; b = 120; }
        else if (y < hill) { const t = y / hill; r = 40 + 200 * t; g = 40 + 110 * t; b = 140 - 40 * t; }
        else { const t = (y - hill) / (200 - hill); r = 40 + 50 * t; g = 110 - 40 * t; b = 40; }
        d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
      }
      p.frames[0] = convert(p, mo, img, { dither: 'ordered', newPalette: false, strength: 1 });
      return p;
    },
  },
  {
    id: 'pointer', label: 'Mouse pointer (16-bit graphics computer hardware sprite, 16 wide)',
    help: 'A hardware sprite: 16 pixels wide, three colours and see-through, as the pointer was. Draw your own game cursor here.',
    make() {
      const { p } = start('amiga-sprite', 'unit', 16, 16);
      p.name = 'Pointer'; p.dirs = 1;
      const f = p.frames[0];
      const ARROW = ['1', '11', '131', '1331', '13331', '133331', '1333331', '13333331', '133333331', '1333331111', '1331331', '131 1331', '11  1331', '1    1331', '     1331', '      11'];
      ARROW.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== ' ') f.px[y * 16 + x] = Number(ch); }));
      return p;
    },
  },
];
