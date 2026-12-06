// EDIT: subtitles (4 Dec 2026; MolkeFKIC: CapCut's auto subtitles are the benchmark, Premiere's text tool the worst).
// A modern overlay (an app extra, not period): one subtitle track over the whole programme, each line a block on the
// timeline with its own words, one style for all of them (with CapCut-like presets), the word being spoken lit up
// when word times are known (from speech recognition) or spread by letters when they aren't. Drawn by Canvas 2D at
// whatever size the picture is, so the preview, the plain export and the look export (over the finished PAL picture)
// all show the same lines. .srt in and out.
import { FPS, uid } from './project';

export interface SubWord { t: number; len: number; w: string }       // frames from the line's start
export interface SubItem { id: string; start: number; len: number; text: string; words?: SubWord[] }
export interface SubStyle {
  font: string;
  size: number;          // letter height, % of the picture's height
  bold: boolean;
  caps: boolean;
  fill: string;
  outline: string;
  outlineW: number;      // % of the letter height (0 = none)
  shadow: boolean;
  box: string;           // a box behind the line ('' = none), any CSS colour
  y: number;             // where the bottom of the text sits, % of the height from the top
  maxW: number;          // the widest a line may be, % of the width
  lines: number;         // at most this many lines (then the letters shrink)
  highlight: string;     // the word being spoken in this colour ('' = no highlight)
  pop: boolean;          // the word being spoken a little bigger
}
export interface Subs { on: boolean; burn: boolean; style: SubStyle; items: SubItem[] }

export const SUB_FONTS = ['Arial', 'Arial Black', 'Impact', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Segoe UI', 'Georgia', 'Times New Roman', 'Courier New', 'Comic Sans MS'];
const BASE: SubStyle = { font: 'Arial', size: 5.5, bold: true, caps: false, fill: '#ffffff', outline: '#000000', outlineW: 14, shadow: true, box: '', y: 88, maxW: 80, lines: 2, highlight: '', pop: false };
/** Ready-made looks, like CapCut's: a click sets every style setting (then change any of them). */
export const SUB_PRESETS: [string, string, SubStyle][] = [
  ['clean', 'Clean white', BASE],
  ['karaoke', 'Word by word (yellow)', { ...BASE, font: 'Arial Black', size: 6.5, caps: true, highlight: '#ffde00', pop: true, y: 80 }],
  ['bold', 'Big bold captions', { ...BASE, font: 'Impact', size: 8, bold: false, caps: true, outlineW: 18, highlight: '#00ff11', pop: true, y: 78, lines: 2, maxW: 70 }],
  ['box', 'Black box', { ...BASE, bold: false, outlineW: 0, shadow: false, box: 'rgba(0,0,0,0.75)', size: 5 }],
  ['teletext', 'Teletext style (yellow on black)', { ...BASE, font: 'Courier New', bold: true, fill: '#ffff00', outlineW: 0, shadow: false, box: '#000000', size: 5 }],
  ['news', 'Lower third', { ...BASE, font: 'Segoe UI', size: 4.5, outlineW: 0, box: 'rgba(170,0,85,0.9)', y: 86, maxW: 70 }],
];
export const newSubs = (): Subs => ({ on: true, burn: true, style: { ...BASE }, items: [] });

export const subAt = (s: Subs | undefined, f: number): SubItem | null => (s?.on ? s.items.find((i) => f >= i.start && f < i.start + i.len) ?? null : null);

/** The line's words with their times: the recognised ones, or spread over the line by their letters. */
export function wordsOf(it: SubItem): SubWord[] {
  const ws = it.text.split(/\s+/).filter(Boolean);
  if (it.words && it.words.length === ws.length) return it.words.map((w, k) => ({ ...w, w: ws[k] }));
  const total = ws.reduce((a, w) => a + w.length + 1, 0) || 1;
  let t = 0;
  return ws.map((w) => { const len = it.len * (w.length + 1) / total, o = { t, len, w }; t += len; return o; });
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** Draw the subtitle line at programme frame f into a w x h picture (over what is there). Returns false when there
 *  is nothing to draw. */
export function drawSubs(x: Ctx, w: number, h: number, s: Subs | undefined, f: number): boolean {
  const it = subAt(s, f);
  if (!it || !s) return false;
  const st = s.style, words = wordsOf(it), now = f - it.start;
  const lit = st.highlight || st.pop ? words.findIndex((q) => now >= q.t && now < q.t + q.len) : -1;
  let px = Math.max(8, (st.size / 100) * h);
  const font = (k: number) => `${st.bold ? 'bold ' : ''}${Math.round(px * k)}px "${st.font}", Arial, sans-serif`;
  const say = (q: string) => (st.caps ? q.toUpperCase() : q);
  // lay the words out in lines no wider than maxW; shrink until they fit in `lines`
  let lines: number[][] = [];
  for (let tries = 0; tries < 12; tries++) {
    x.font = font(1);
    const space = x.measureText(' ').width, max = (st.maxW / 100) * w;
    lines = [[]]; let lw = 0;
    words.forEach((q, k) => {
      const ww = x.measureText(say(q.w)).width;
      if (lines[lines.length - 1].length && lw + space + ww > max) { lines.push([]); lw = 0; }
      lw += (lw ? space : 0) + ww; lines[lines.length - 1].push(k);
    });
    if (lines.length <= Math.max(1, st.lines)) break;
    px *= 0.9;
  }
  x.font = font(1);
  const space = x.measureText(' ').width, lh = px * 1.25, bottom = (st.y / 100) * h;
  x.save();
  x.textBaseline = 'alphabetic'; x.lineJoin = 'round'; x.miterLimit = 2;
  lines.forEach((ln, li) => {
    const base = bottom - (lines.length - 1 - li) * lh - px * 0.22;
    const scale = (k: number) => (k === lit && st.pop ? 1.08 : 1);
    const widths = ln.map((k) => { x.font = font(scale(k)); const v = x.measureText(say(words[k].w)).width; x.font = font(1); return v; });
    const total = widths.reduce((a, b) => a + b, 0) + space * (ln.length - 1);
    let cx = (w - total) / 2;
    if (st.box) { x.fillStyle = st.box; const pad = px * 0.25; x.fillRect(cx - pad, base - px * 0.95, total + pad * 2, lh); }
    ln.forEach((k, j) => {
      const q = say(words[k].w), on = k === lit, big = scale(k);
      x.font = font(big);
      const left = cx;
      if (st.shadow) { x.fillStyle = 'rgba(0,0,0,0.6)'; x.fillText(q, left + px * 0.06, base + px * 0.06); }
      if (st.outlineW > 0) { x.strokeStyle = st.outline; x.lineWidth = px * big * st.outlineW / 100; x.strokeText(q, left, base); }
      x.fillStyle = on && st.highlight ? st.highlight : st.fill; x.fillText(q, left, base);
      x.font = font(1);
      cx += widths[j] + space;
    });
  });
  x.restore();
  return true;
}
/** What the drawing depends on at frame f (the line, the lit word and the style), for caching. */
export function subKey(s: Subs | undefined, f: number): string {
  const it = subAt(s, f);
  if (!it || !s) return '';
  const now = f - it.start, lit = s.style.highlight || s.style.pop ? wordsOf(it).findIndex((q) => now >= q.t && now < q.t + q.len) : -1;
  return `${it.id}|${it.text}|${lit}|${JSON.stringify(s.style)}`;
}

// ---------- automatic subtitles (whisper.cpp's full JSON, electron/whisper.cjs) ----------
interface WToken { text: string; offsets?: { from: number; to: number }; t_dtw?: number }
interface WSeg { offsets: { from: number; to: number }; text: string; tokens?: WToken[] }
/** How heard speech is cut into lines: at most this many words and letters a line, a new line after a pause this
 *  long (s) or at the end of a sentence. CapCut-like short lines. */
export interface SpeechLines { words: number; chars: number; pause: number }
export const SPEECH_LINES: SpeechLines = { words: 6, chars: 36, pause: 0.7 };
const special = (t: string) => /^\s*(\[_[^\]]*\]|<\|[^|]*\|>)\s*$/.test(t);
const noise = (w: string) => /^[[(♪*].*[\])♪*]$/.test(w) || /^\[|\]$/.test(w);
/** Subtitle lines, with every word's time, from whisper's JSON. Times are ms from `from` (programme frame). */
export function fromWhisper(json: unknown, from = 0, opt: SpeechLines = SPEECH_LINES): SubItem[] {
  const segs = ((json as { transcription?: WSeg[] })?.transcription ?? []);
  const fr = (ms: number) => from + Math.round((ms / 1000) * FPS);
  // words: tokens joined until the next one that starts with a space
  type W = { w: string; a: number; b: number; seg: number };
  const words: W[] = [];
  segs.forEach((sg, si) => {
    const toks = sg.tokens?.length ? sg.tokens : [{ text: sg.text, offsets: sg.offsets }];
    let cur: W | null = null;
    for (const tk of toks) {
      if (!tk.text || special(tk.text)) continue;
      const a = tk.t_dtw !== undefined && tk.t_dtw >= 0 ? tk.t_dtw * 10 : tk.offsets?.from ?? sg.offsets.from;
      const b = tk.offsets?.to ?? sg.offsets.to;
      if (!cur || /^\s/.test(tk.text)) {
        const t = tk.text.trim();
        if (!t) continue;
        cur = { w: t, a, b: Math.max(a, b), seg: si }; words.push(cur);
        if (!tk.offsets && !sg.tokens?.length) { // no word times at all: one word per space, spread later
          words.pop(); for (const x of t.split(/\s+/)) words.push({ w: x, a: -1, b: -1, seg: si });
          cur = null;
        }
      } else { cur.w += tk.text; cur.b = Math.max(cur.b, b); }
    }
  });
  const clean = words.filter((q) => !noise(q.w));
  // lines
  const out: SubItem[] = [];
  let ln: W[] = [];
  const close = (next?: W) => {
    if (!ln.length) return;
    const segOf = segs[ln[0].seg];
    const timed = ln.every((q) => q.a >= 0);
    const a = timed ? ln[0].a : segOf.offsets.from;
    let b = timed ? Math.max(...ln.map((q) => q.b)) : segs[ln[ln.length - 1].seg].offsets.to;
    b = Math.max(b, a + 400);                                         // at least 0.4 s on screen
    if (next && next.a >= 0) b = Math.min(b, Math.max(a + 40, next.a));
    const start = fr(a), len = Math.max(1, fr(b) - start);
    const item: SubItem = { id: uid(), start, len, text: ln.map((q) => q.w).join(' ') };
    if (timed) item.words = ln.map((q, k) => {
      const t = Math.max(0, fr(q.a) - start), e = k + 1 < ln.length ? fr(ln[k + 1].a) - start : len;
      return { t: Math.min(t, len - 1), len: Math.max(1, Math.min(len, e) - Math.min(t, len - 1)), w: q.w };
    });
    out.push(item); ln = [];
  };
  clean.forEach((q, k) => {
    const prev = ln[ln.length - 1];
    if (prev) {
      const chars = ln.reduce((n, x) => n + x.w.length + 1, 0) + q.w.length;
      const gap = q.a >= 0 && prev.b >= 0 ? (q.a - prev.b) / 1000 : 0;
      if (ln.length >= opt.words || chars > opt.chars || gap > opt.pause || (/[.?!]$/.test(prev.w) && ln.length >= 2) || (q.a < 0 && q.seg !== prev.seg)) close(q);
    }
    ln.push(q);
    if (k === clean.length - 1) close();
  });
  // no overlaps (a line ends where the next begins)
  out.sort((x, y) => x.start - y.start);
  for (let i = 0; i + 1 < out.length; i++) if (out[i].start + out[i].len > out[i + 1].start) {
    const len = Math.max(1, out[i + 1].start - out[i].start);
    out[i].len = len;
    out[i].words?.forEach((w) => { w.t = Math.min(w.t, len - 1); w.len = Math.max(1, Math.min(w.len, len - w.t)); });
  }
  return out;
}

// ---------- .srt ----------
const srtTime = (f: number) => { const ms = Math.round((f / FPS) * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
/** The lines as an .srt file (times from `from`, the export's start). */
export function toSrt(s: Subs, from = 0, to = Infinity): string {
  return s.items.filter((i) => i.start + i.len > from && i.start < to).sort((a, b) => a.start - b.start)
    .map((i, k) => `${k + 1}\n${srtTime(Math.max(0, i.start - from))} --> ${srtTime(Math.min(to, i.start + i.len) - from)}\n${i.text}\n`).join('\n');
}
/** Lines from an .srt (or .vtt) file. */
export function fromSrt(text: string): SubItem[] {
  const t = (v: string) => { const m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(v) ?? /(\d+):(\d+)[,.](\d+)/.exec(v); if (!m) return null; const [h, mi, s, ms] = m.length === 5 ? m.slice(1).map(Number) : [0, ...m.slice(1).map(Number)]; return Math.round((h * 3600 + mi * 60 + s + ms / 1000) * FPS); };
  const out: SubItem[] = [];
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const ls = block.split('\n').filter((l) => l.trim() && l.trim() !== 'WEBVTT');
    const ti = ls.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue;
    const [a, b] = ls[ti].split('-->').map((v) => t(v.trim()));
    const words = ls.slice(ti + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (a === null || b === null || !words || b <= a) continue;
    out.push({ id: uid(), start: a, len: b - a, text: words });
  }
  return out;
}

/** Burn the line at frame f into a finished R G B frame (the look export's 8-bit or 16-bit pixels), over it. */
let burnCanvas: OffscreenCanvas | null = null;
export function burnSubs(rgb: Uint8Array | Uint16Array, w: number, h: number, s: Subs | undefined, f: number) {
  if (!s?.burn || !subAt(s, f)) return;
  if (!burnCanvas || burnCanvas.width !== w || burnCanvas.height !== h) burnCanvas = new OffscreenCanvas(w, h);
  const x = burnCanvas.getContext('2d', { willReadFrequently: true })!;
  x.clearRect(0, 0, w, h);
  drawSubs(x, w, h, s, f);
  const d = x.getImageData(0, 0, w, h).data, k = rgb instanceof Uint16Array ? 257 : 1;
  for (let i = 0, j = 0; i < d.length; i += 4, j += 3) {
    const a = d[i + 3];
    if (!a) continue;
    const t = a / 255;
    for (let c = 0; c < 3; c++) rgb[j + c] = Math.round(rgb[j + c] * (1 - t) + d[i + c] * k * t);
  }
}
