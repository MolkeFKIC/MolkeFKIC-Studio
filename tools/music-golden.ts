// RADIO & MUSIC golden outputs: the same rule as the TV Chain and TV sound (MolkeFKIC, 2 Dec 2026): interface and speed
// work may NEVER change what the library, the editor or the radio chain produce. Fixed library items, every radio
// preset and a session full of clip operations are rendered and compared with docs/audio/music-golden.json.
//
// Run: npm run test:music-golden              (fails if any output moved)
//      npm run test:music-golden -- --record  (ONLY for a deliberate, owner-approved change to the research or maths)
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { processRadio, RADIO_PRESETS } from '../src/audio/radio';
import { libraryItems } from '../src/audio/music/library';
import { renderSong } from '../src/audio/music/song';
import { mixdown, newClip, newSession, Source } from '../src/audio/music/session';
import { programme } from '../src/audio/signals';
import { writeWav, Clip } from '../src/audio/wav';

const FILE = 'docs/audio/music-golden.json';
const record = process.argv.includes('--record');
const TOL = 1; // hundredths of a dB
function print(c: Clip) {
  const hash = createHash('sha256').update(writeWav(c, 16, 1)).digest('hex');
  const blk = Math.round(c.rate * 0.05), out: number[] = [];
  for (const ch of c.channels) for (let b = 0; b + blk <= ch.length; b += blk) {
    let s = 0; for (let i = b; i < b + blk; i++) s += ch[i] * ch[i];
    out.push(Math.round(100 * 10 * Math.log10(Math.max(s / blk, 1e-14))));
  }
  return { hash, blocks: out };
}
type Print = ReturnType<typeof print>;
const prog = programme(4);
const items = libraryItems();
const ITEMS = ['pk-1982-85-0-Logo :05', 'pk-1986-88-3-Choir logo :05', 'pk-1988-92-5-Logo :05', 'pk-1993-98-12-Logo :05', 'st-1986-88-1', 'id-1982-85-0',
  'os-analog808-kick', 'os-analog808-crash', 'os-analog909-ohh', 'os-linn-snare', 'os-sp1200-snare', 'fx-orch-0', 'lp-sp1200-swing'];
type Case = { name: string; run: () => Clip };
const CASES: Case[] = [
  ...ITEMS.map((id) => ({ name: `library ${id}`, run: () => { const it = items.find((i) => i.id === id); if (!it) throw new Error(`no library item ${id}`); const r = renderSong(it.song()); return { rate: 48000, channels: [r.L, r.R] }; } })),
  ...RADIO_PRESETS.map((p) => ({ name: `radio ${p.name}, programme`, run: () => ({ rate: 48000, channels: processRadio(prog.channels, p.look) }) })),
  { name: 'session: trim, fades, reverse, varispeed, stretch, pitch, loops, pans, mute', run: () => {
    const src: Source = { id: 'p', name: 'programme', rate: 48000, channels: prog.channels };
    const se = newSession();
    se.clips.push({ ...newClip('a', 'p', 0, 0, 1.5), inPoint: 0.3, fadeIn: 0.2, fadeOut: 0.4, fadeShape: 'linear', gainDb: -3, pan: -0.5 },
      { ...newClip('b', 'p', 1, 0.5, 1), reverse: true, speed: 1.5, loops: 1, pan: 0.7 },
      { ...newClip('c', 'p', 2, 1, 1.2), stretch: 1.6 }, { ...newClip('d', 'p', 3, 2, 1), pitch: -5, fadeShape: 'log', fadeOut: 0.5 },
      { ...newClip('e', 'p', 4, 0, 3), mute: true });
    se.tracks[1].gainDb = -6; se.masterDb = -2;
    const [L, R] = mixdown(se, new Map([['p', src]]));
    return { rate: 48000, channels: [L, R] };
  } },
];
const t0 = Date.now();
const old: Record<string, Print> = (() => { try { return JSON.parse(readFileSync(FILE, 'utf8')).cases; } catch { return {}; } })();
const out: Record<string, Print> = {};
let fails = 0;
console.log('RADIO & MUSIC golden outputs\n');
for (const c of CASES) {
  const p = print(c.run()); out[c.name] = p;
  if (record) continue;
  const w = old[c.name];
  if (!w) { console.log(`FAIL  ${c.name}: no recorded output (run with --record once, with MolkeFKIC's OK)`); fails++; continue; }
  if (w.hash === p.hash) { console.log(`PASS  ${c.name}: bit-identical`); continue; }
  let worst = w.blocks.length === p.blocks.length ? 0 : Infinity;
  for (let i = 0; i < w.blocks.length && worst < Infinity; i++) worst = Math.max(worst, Math.abs(w.blocks[i] - p.blocks[i]));
  const ok = worst <= TOL; if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}: bytes differ, worst block ${(worst / 100).toFixed(2)} dB (limit ${(TOL / 100).toFixed(2)})`);
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);
if (record) {
  writeFileSync(FILE, JSON.stringify({ note: 'Recorded outputs of the RADIO & MUSIC side. Re-record ONLY for a deliberate, owner-approved change to the research or maths (npm run test:music-golden -- --record).',
    recorded: new Date().toISOString(), block_ms: 50, cases: out }) + '\n');
  console.log(`Recorded ${Object.keys(out).length} outputs to ${FILE} (${secs} s).`);
} else {
  console.log(fails ? `\n${fails} output(s) CHANGED (${secs} s). The music and radio outputs must not change for interface or speed work.` : `\nAll ${CASES.length} radio & music outputs match (${secs} s).`);
  process.exit(fails ? 1 : 0);
}
