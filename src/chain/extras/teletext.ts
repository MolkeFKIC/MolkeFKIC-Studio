// TV Chain extra: teletext pages. A level-1 teletext decoder of the period, as in the set: the page (40 x 25
// characters, X.teletext_page) is decoded from its control codes, drawn from the 5 x 9 character matrix with
// character rounding (X.teletext_character), and driven straight into the picture tube's R, G and B (no PAL decode:
// X.teletext_display_path). Reception matters: the data rides on lines 7-22 / 320-335 (X.teletext_vbi_lines) at
// 6.9375 Mbit/s, so snow and ghosts cause bit errors; a parity failure keeps the last good character
// (X.teletext_errors, stand-in model).
import fontJson from './teletext-font.json';
import { Planes } from '../planes';
import { W601, H601 } from '../pal';
import { PIC_X0, PIC_W } from '../camera';
import { SpecTable } from '../spec';
import { ChainSettings } from '../settings';
import { snrSum } from '../pal';
import { rng } from '../dsp';
import { xspec } from './xspec';

export const COLS = 40, ROWS = 25;
export type TeletextMode = 'text' | 'mix' | 'box';
/** A page as the decoder holds it: 25 rows of 40 seven-bit bytes (row 0 = the header). */
export interface TeletextJob {
  page: Uint8Array;           // 1000 bytes
  pageNo: string;             // e.g. "100"
  service: string;            // the header's service name (our own channel name)
  clockStart: number;         // header clock, seconds past midnight at frame 0
  mode: TeletextMode;
  reveal: boolean;
  receptions: number;         // how many times the page has come round (each good copy replaces errors)
  seed: number;
}

const FONT = fontJson.rows as number[][];
const COLOURS: [number, number, number][] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];

// ---------- writing pages: markup <-> bytes ----------
/** Control codes by name, for the page editor's {name} markup. */
export const CODES: Record<string, number> = {
  red: 0x01, green: 0x02, yellow: 0x03, blue: 0x04, magenta: 0x05, cyan: 0x06, white: 0x07,
  flash: 0x08, steady: 0x09, end: 0x0a, start: 0x0b, normal: 0x0c, double: 0x0d,
  gred: 0x11, ggreen: 0x12, gyellow: 0x13, gblue: 0x14, gmagenta: 0x15, gcyan: 0x16, gwhite: 0x17,
  conceal: 0x18, contig: 0x19, sep: 0x1a, black: 0x1c, newbg: 0x1d, hold: 0x1e, release: 0x1f,
};
const NAMES = Object.fromEntries(Object.entries(CODES).map(([k, v]) => [v, k]));
/** UK set: these display characters are typed as the symbol they show. */
const UK: Record<string, number> = { '£': 0x23, '←': 0x5b, '½': 0x5c, '→': 0x5d, '↑': 0x5e, '#': 0x5f, '—': 0x60, '¼': 0x7b, '‖': 0x7c, '¾': 0x7d, '÷': 0x7e };
const UK_BACK = Object.fromEntries(Object.entries(UK).map(([k, v]) => [v, k]));

/** One row of markup -> 40 bytes. {red} etc. are control codes; {7f} is any byte in hex (a mosaic block, say);
 *  {{ is a literal brace. Text past 40 cells is cut; short rows are filled with spaces. */
export function rowBytes(text: string): Uint8Array {
  const out = new Uint8Array(COLS).fill(0x20);
  let n = 0, i = 0;
  while (i < text.length && n < COLS) {
    const ch = text[i];
    if (ch === '{' && text[i + 1] === '{') { out[n++] = 0x7b; i += 2; continue; }
    if (ch === '{') {
      const e = text.indexOf('}', i);
      if (e > i) {
        const name = text.slice(i + 1, e).toLowerCase();
        if (name in CODES) { out[n++] = CODES[name]; i = e + 1; continue; }
        if (/^[0-7][0-9a-f]$/.test(name)) { out[n++] = parseInt(name, 16); i = e + 1; continue; }
      }
    }
    const c = UK[ch] ?? ch.charCodeAt(0);
    out[n++] = c >= 0x20 && c < 0x7f ? c : 0x3f; // anything else shows as '?' (no fadas in teletext's UK set)
    i++;
  }
  return out;
}
export function bytesRow(b: Uint8Array): string {
  let s = '';
  for (const c of b) s += c < 0x20 ? (NAMES[c] ? `{${NAMES[c]}}` : `{${c.toString(16).padStart(2, '0')}}`) : c === 0x7b ? '{7b}' : c === 0x7d ? '{7d}' : c === 0x7f ? '{7f}' : UK_BACK[c] ?? String.fromCharCode(c);
  return s.replace(/ +$/, '');
}
/** Rows 1-24 from the editor's text (one line a row). */
export function pageFromMarkup(text: string): Uint8Array {
  const page = new Uint8Array(COLS * ROWS).fill(0x20);
  text.split(/\r?\n/).slice(0, ROWS - 1).forEach((line, r) => page.set(rowBytes(line), (r + 1) * COLS));
  return page;
}
export const markupFromPage = (page: Uint8Array) => Array.from({ length: ROWS - 1 }, (_, r) => bytesRow(page.subarray((r + 1) * COLS, (r + 2) * COLS))).join('\n').replace(/\n+$/, '');

/** .tti (the plain-text page format teletext editors use): OL,<row>,<text> lines, control codes as ESC + (code + 64)
 *  or as bytes with the top bit set. */
export function readTti(text: string): { page: Uint8Array; pageNo?: string; title?: string } {
  const page = new Uint8Array(COLS * ROWS).fill(0x20);
  let pageNo: string | undefined, title: string | undefined;
  for (const line of text.split(/\r?\n/)) {
    const m = /^OL,(\d+),(.*)$/.exec(line);
    if (m) {
      const r = Number(m[1]);
      if (r < 1 || r >= ROWS) continue;
      const bytes: number[] = [];
      const t = m[2];
      for (let i = 0; i < t.length && bytes.length < COLS; i++) {
        const c = t.charCodeAt(i);
        if (c === 0x1b && i + 1 < t.length) { bytes.push((t.charCodeAt(++i) - 0x40) & 0x7f); continue; }
        bytes.push(c >= 0x80 && c < 0x100 ? c & 0x7f : c < 0x80 ? c : 0x3f);
      }
      const row = new Uint8Array(COLS).fill(0x20); row.set(bytes.slice(0, COLS)); page.set(row, r * COLS);
    } else if (line.startsWith('PN,')) pageNo = line.slice(3, 6);
    else if (line.startsWith('DE,')) title = line.slice(3);
  }
  return { page, pageNo, title };
}
export function writeTti(page: Uint8Array, pageNo: string, title: string): string {
  const out = [`DE,${title}`, `PN,${pageNo}00`, 'SC,0000', 'PS,8000'];
  for (let r = 1; r < ROWS; r++) {
    const row = page.subarray(r * COLS, (r + 1) * COLS);
    if (row.every((c) => c === 0x20)) continue;
    let s = '';
    for (const c of row) s += c < 0x20 ? '\x1b' + String.fromCharCode(c + 0x40) : String.fromCharCode(c);
    out.push(`OL,${r},${s}`);
  }
  return out.join('\r\n') + '\r\n';
}

// ---------- reception: bit errors from the eye height and the noise ----------
const erfc = (x: number) => { // Abramowitz and Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x);
  return x >= 0 ? y : 2 - y;
};
const Q = (x: number) => 0.5 * erfc(x / Math.SQRT2);

/** The bit error rate for this look's reception, and why. Studio path: the clean house signal (no errors). */
export function bitErrorRate(s: SpecTable, set: ChainSettings): { p: number; why: string } {
  if (set.path !== 'home' || !set.on.H) return { p: 0, why: 'studio signal: no reception errors' };
  if (set.on.N) return { p: 0.5, why: 'played from a home video recording: the tape\'s 3 MHz picture can\'t carry 6.9 Mbit/s data, so no teletext' };
  const K = set.K, on = set.on.K;
  const deflect = on && K.deflector;
  const margin = xspec.v('X.teletext_decoding_margin', deflect ? 'transposer' : 'main_transmitter') / 100;
  const amp = xspec.num('X.teletext_data_amplitude') / xspec.v('X.teletext_data_amplitude', 'white_mv');
  const echo = !on ? 0 : deflect ? Math.max(Math.pow(10, K.hop1EchoDb / 20), Math.pow(10, K.hop2EchoDb / 20)) : K.echo ? Math.pow(10, K.echoDb / 20) : 0;
  const halfEye = Math.max(0, amp * (margin - echo) / 2);
  if (!on) return { p: 0, why: `no reception noise (stage K off); eye ${Math.round(margin * 100)} %` };
  const snr = deflect ? snrSum(K.hop1Snr, K.hop2Snr) : K.snrDb;
  const weighting = s.v('J.uk_main_tx_budget', 'chain_weighted_db') - s.v('J.uk_main_tx_budget', 'chain_unweighted_db');
  const sigma = Math.pow(10, -(snr - weighting) / 20);
  const p = halfEye <= 0 ? 0.5 : Q(halfEye / sigma);
  return { p, why: `eye ${Math.round(100 * (margin - echo))} % of ${Math.round(amp * 700)} mV (${deflect ? 'transposer' : 'main transmitter'} margin${echo ? ', less the ghost' : ''}), noise ${(sigma * 700).toFixed(1)} mV rms: ${p < 1e-12 ? 'no bit errors to speak of' : `one bit in ${Math.round(1 / p).toLocaleString('en-GB')} wrong`}` };
}

const parityOk = (b: number) => { let x = b & 0xff, n = 0; while (x) { n += x & 1; x >>= 1; } return (n & 1) === 1; };
const withParity = (c: number) => (parityOk(c) ? c : c | 0x80);

/** The page as the decoder ends up holding it after `receptions` passes with bit error rate p. */
export function receive(page: Uint8Array, p: number, receptions: number, seed: number): Uint8Array {
  if (p <= 0) return page;
  const held = new Uint8Array(page.length).fill(0x20), good = new Uint8Array(page.length);
  const r = rng(seed * 7919 + 17);
  for (let k = 0; k < Math.max(1, receptions); k++) {
    for (let i = COLS; i < page.length; i++) {          // row 0 is the decoder's own header line
      let b = withParity(page[i]);
      for (let bit = 0; bit < 8; bit++) if (r.u() < p) b ^= 1 << bit;
      if (parityOk(b)) { held[i] = b & 0x7f; good[i] = 1; }
      else if (!good[i]) held[i] = 0x20;                 // nothing good yet: a space
    }
  }
  for (let i = 0; i < COLS; i++) held[i] = page[i];
  return held;
}

// ---------- the decoder: control codes -> a 480 x 500 dot picture ----------
const SEP = 0x1a;
const isMosaicBlock = (c: number) => (c >= 0x20 && c < 0x40) || (c >= 0x60 && c < 0x80);

interface Cell { ch: number; mosaic: boolean; sep: boolean; fg: number; bg: number; flash: boolean; conceal: boolean; box: boolean; dbl: boolean }

/** Decode one row into cells, with level 1's set-at / set-after rules. */
function decodeRow(bytes: Uint8Array): Cell[] {
  const cells: Cell[] = [];
  let fg = 7, bg = 0, mosaic = false, sep = false, flash = false, conceal = false, box = false, dbl = false, hold = false;
  let held = 0x20, heldSep = false;
  for (let x = 0; x < COLS; x++) {
    const c = bytes[x] & 0x7f;
    // set-at codes change this cell
    if (c === 0x09) flash = false;
    else if (c === 0x0c) { if (dbl) held = 0x20; dbl = false; }
    else if (c === 0x18) conceal = true;
    else if (c === 0x19) sep = false;
    else if (c === SEP) sep = true;
    else if (c === 0x1c) bg = 0;
    else if (c === 0x1d) bg = fg;
    else if (c === 0x1e) hold = true;
    const ch = c < 0x20 ? (hold && mosaic ? held : 0x20) : c;
    const cell: Cell = { ch, mosaic: mosaic && (c >= 0x20 ? isMosaicBlock(c) : hold), sep: c < 0x20 ? heldSep : sep, fg, bg, flash, conceal, box, dbl };
    if (c >= 0x20 && mosaic && isMosaicBlock(c)) { held = c; heldSep = sep; }
    if (c >= 0x20 && mosaic && !isMosaicBlock(c)) cell.mosaic = false; // capitals in graphics mode show as letters ("blast-through")
    cells.push(cell);
    // set-after codes change the next cell
    if (c >= 0x01 && c <= 0x07) { fg = c; mosaic = false; conceal = false; held = 0x20; }
    else if (c >= 0x11 && c <= 0x17) { fg = c - 0x10; mosaic = true; conceal = false; }
    else if (c === 0x08) flash = true;
    else if (c === 0x0a) box = false;
    else if (c === 0x0b) box = true;
    else if (c === 0x0d) { if (!dbl) held = 0x20; dbl = true; }
    else if (c === 0x1f) hold = false;
  }
  return cells;
}

/** The character's dots after rounding: 12 half-dots x 20 lines (each matrix dot is 2 x 2, plus the half-dot
 *  diagonal fill the SAA5050 added on the in-between lines). */
const ROUNDED = new Map<number, Uint8Array>();
function rounded(ch: number): Uint8Array {
  let g = ROUNDED.get(ch);
  if (g) return g;
  const m = FONT[ch - 0x20] ?? FONT[0];
  const on = (r: number, c: number) => r >= 0 && r < 10 && c >= 0 && c < 6 && ((m[r] >> (5 - c)) & 1) === 1;
  g = new Uint8Array(12 * 20);
  for (let r = 0; r < 10; r++) for (let c = 0; c < 6; c++) if (on(r, c)) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) g[(2 * r + dy) * 12 + 2 * c + dx] = 1;
  for (let r = 0; r < 9; r++) for (let c = 0; c < 6; c++) {
    // a diagonal down to the right with both sides empty: fill the half-dot either side of the joint
    if (on(r, c) && on(r + 1, c + 1) && !on(r, c + 1) && !on(r + 1, c)) { g[(2 * r + 1) * 12 + 2 * c + 2] = 1; g[(2 * r + 2) * 12 + 2 * c + 1] = 1; }
    if (on(r, c + 1) && on(r + 1, c) && !on(r, c) && !on(r + 1, c + 1)) { g[(2 * r + 1) * 12 + 2 * c + 1] = 1; g[(2 * r + 2) * 12 + 2 * c + 2] = 1; }
  }
  ROUNDED.set(ch, g);
  return g;
}
/** Mosaic block: 2 x 3 blocks (bits 0-5 = top-left, top-right, mid-left, mid-right, bottom-left, bottom-right);
 *  rows 3, 4, 3 matrix lines high (6, 8, 6 lines); separated graphics leave a 1-dot gap left and below. */
function mosaicOn(ch: number, x: number, y: number, sep: boolean): boolean {
  const bits = (ch & 0x1f) | ((ch & 0x40) >> 1);
  const col = x < 6 ? 0 : 1, row = y < 6 ? 0 : y < 14 ? 1 : 2;
  if (!((bits >> (row * 2 + col)) & 1)) return false;
  if (!sep) return true;
  const lx = x - col * 6, rowEnd = row === 0 ? 6 : row === 1 ? 14 : 20;
  return lx >= 2 && y < rowEnd - 2;
}

/** The page drawn as the decoder's RGB: 480 half-dots x 500 lines, plus a mask of what is "box" and what is text
 *  foreground (for mix and box modes). time = seconds (for flash). */
export function drawPage(page: Uint8Array, job: Pick<TeletextJob, 'reveal'>, time: number) {
  const W = COLS * 12, H = ROWS * 20;
  const rgb = new Uint8Array(W * H), fgMask = new Uint8Array(W * H), boxMask = new Uint8Array(W * H);
  const flashOn = (time % 1) < 0.75; // stand-in: about once a second, on three quarters of the time
  let skipNext = false;
  for (let r = 0; r < ROWS; r++) {
    if (skipNext) { skipNext = false; continue; }
    const cells = decodeRow(page.subarray(r * COLS, (r + 1) * COLS));
    const hasDouble = r < ROWS - 2 && cells.some((c) => c.dbl);
    for (let cx = 0; cx < COLS; cx++) {
      const c = cells[cx];
      const hidden = (c.conceal && !job.reveal) || (c.flash && !flashOn);
      const rows = hasDouble ? 40 : 20;
      for (let y = 0; y < rows; y++) {
        const yy = c.dbl ? y >> 1 : hasDouble && y >= 20 ? -1 : y;    // a double-height row's normal cells leave the lower row to the background
        for (let x = 0; x < 12; x++) {
          let lit = false;
          if (yy >= 0 && !hidden && c.ch > 0x20) lit = c.mosaic ? mosaicOn(c.ch, x, yy, c.sep) : rounded(c.ch)[yy * 12 + x] === 1;
          const o = (r * 20 + y) * W + cx * 12 + x;
          rgb[o] = lit ? c.fg : c.bg; fgMask[o] = lit ? 1 : 0; boxMask[o] = c.box ? 1 : 0;
        }
      }
    }
    if (hasDouble) skipNext = true;
  }
  return { W, H, rgb, fgMask, boxMask };
}

/** The header row: the page number the set is showing, the service name, and the running clock. */
export function headerRow(job: TeletextJob, secs: number): Uint8Array {
  const t = ((Math.floor(secs) % 86400) + 86400) % 86400;
  const hh = String(Math.floor(t / 3600)).padStart(2, '0'), mm = String(Math.floor(t / 60) % 60).padStart(2, '0'), ss = String(t % 60).padStart(2, '0');
  // columns 0-7: the decoder's own page number; 8-31: the service's header; 31-39: the clock
  const row = new Uint8Array(COLS).fill(0x20);
  row.set(rowBytes(`P${job.pageNo.slice(0, 3)}`).subarray(0, 8), 0);
  row.set(rowBytes(`{yellow}${job.service.toUpperCase()}`).subarray(0, 23), 8);
  row.set(rowBytes(`{white}${hh}:${mm}/${ss}`).subarray(0, 9), 31);
  return row;
}

/** Lay the decoded page onto the set's R'G'B' (the 720 x 576 grid), in place. Text width 40 µs (X.teletext_geometry),
 *  centred; 500 lines, centred. */
export function teletextOver(sig: Planes, job: TeletextJob, s: SpecTable, set: ChainSettings, frame: number): { why: string } {
  const ber = bitErrorRate(s, set);
  const page = job.page.slice();
  page.set(headerRow(job, job.clockStart + frame / 25), 0);
  const held = receive(page, ber.p, job.receptions, job.seed);
  const d = drawPage(held, job, frame / 25);
  const widthUs = xspec.v('X.teletext_geometry', 'text_width_us');
  const tw = Math.round(widthUs * 13.5), x0 = PIC_X0 + Math.round((PIC_W - tw) / 2), y0 = Math.round((H601 - d.H) / 2);
  const step = d.W / tw;
  for (let y = 0; y < d.H; y++) {
    const oy = y0 + y; if (oy < 0 || oy >= H601) continue;
    for (let x = 0; x < tw; x++) {
      // each 13.5 MHz sample averages the half-dots under it (the RGB path's own rise time is not modelled)
      const a = x * step, b = a + step;
      let rr = 0, gg = 0, bb = 0, fg = 0, bx = 0;
      for (let k = Math.floor(a); k < Math.ceil(b); k++) {
        const w = Math.min(b, k + 1) - Math.max(a, k); if (w <= 0) continue;
        const o = y * d.W + k, c = COLOURS[d.rgb[o]];
        rr += c[0] * w; gg += c[1] * w; bb += c[2] * w; fg += d.fgMask[o] * w; bx += d.boxMask[o] * w;
      }
      rr /= step; gg /= step; bb /= step; fg /= step; bx /= step;
      const i = oy * W601 + x0 + x;
      // text: the whole page; mix: only the letters, over the picture; box: the boxed parts only (subtitles)
      const k = job.mode === 'text' ? 1 : job.mode === 'mix' ? fg : bx;
      sig.r[i] += (rr - sig.r[i]) * k; sig.g[i] += (gg - sig.g[i]) * k; sig.b[i] += (bb - sig.b[i]) * k;
    }
  }
  if (job.mode === 'text') {
    // outside the text area the set blanks the picture too
    for (let y = 0; y < H601; y++) for (let x = 0; x < W601; x++) {
      if (y >= y0 && y < y0 + d.H && x >= x0 && x < x0 + tw) continue;
      const i = y * W601 + x; sig.r[i] = 0; sig.g[i] = 0; sig.b[i] = 0;
    }
  }
  return { why: ber.why };
}

/** Our own sample page (no real service's page copied). */
export const SAMPLE_PAGE = [
  '{gblue}{newbg}{gwhite}{37}{23}{23}{23}{33} {yellow}{double}STUDIO TEXT',
  '{gblue}{newbg}{gwhite}{35}{6a}{23}{6a}{35} {yellow}{double}STUDIO TEXT',
  '',
  '{cyan}NEWS{white}........{yellow}101 {cyan}SPORT{white}.....{yellow}300',
  '{cyan}WEATHER{white}.....{yellow}150 {cyan}TV & RADIO{yellow}600',
  '{cyan}TRAVEL{white}......{yellow}180 {cyan}FARMING{white}...{yellow}700',
  '{cyan}THE PUB{white}.....{yellow}200 {cyan}SUBTITLES{yellow}888',
  '',
  '{red}{newbg}{yellow}TONIGHT: THE LANDLORD\'S ROUND IS ON',
  '',
  '{white}Last orders at 11.30. The taxi leaves',
  '{white}from the phone box: be in it.',
  '',
  '{gmagenta}{sep}ppppppppppppppppppppppppppppppppppppp',
  '{magenta}Answers to yesterday\'s quiz {flash}{yellow}REVEAL',
  '{magenta}Q: Who drinks the dregs?{white}{conceal}EVERYONE',
  '', '', '', '', '', '',
  '{blue}{newbg}{yellow}Next 111 {red}News {green}Sport {cyan}Index',
].join('\n');
