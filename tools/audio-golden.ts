// AUDIO tab golden outputs: the same rule as the TV Chain's (MolkeFKIC, 2 Dec 2026): interface and speed work may NEVER
// change what the sound chain produces. This runs fixed test sounds through every preset and compares them with the
// outputs recorded in docs/audio/golden.json.
//
// Run: npm run test:audio-golden              (fails if any output moved)
//      npm run test:audio-golden -- --record  (ONLY for a deliberate, owner-approved change to the research or maths)
//
// Each case keeps an exact fingerprint (SHA-256 of the 16-bit WAV) and the level of every 50 ms block in hundredths
// of a dB. Bit-identical = PASS. Different bytes but every block within 0.01 dB = PASS with a note (float rounding
// from a re-ordered sum). Anything more = FAIL.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { processAudio } from '../src/audio/engine';
import { PRESETS, cleanLook, AudioLook } from '../src/audio/look';
import { programme, sweep, tone } from '../src/audio/signals';
import { writeWav, Clip } from '../src/audio/wav';
import { resample } from '../src/audio/dsp';

const FILE = 'docs/audio/golden.json';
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

const prog = programme(6), sw = sweep(3);
const at441: Clip = { rate: 44100, channels: prog.channels.map((c) => resample(c, 48000, 44100)), name: 'programme at 44.1 kHz' };
const monoTone = tone(1000, 2, 8);
type Case = { name: string; clip: Clip; look: AudioLook };
const CASES: Case[] = [
  ...PRESETS.map((p) => ({ name: `${p.name}, programme`, clip: prog, look: cleanLook(p) })),
  ...PRESETS.map((p) => ({ name: `${p.name}, sweep`, clip: sw, look: cleanLook(p) })),
  { name: 'Home TV mono FM, programme at 44.1 kHz in', clip: at441, look: cleanLook(PRESETS[1]) },
  { name: 'Home TV mono FM, 1 kHz at PPM 6 (mono file), +6 dB in, seed 5', clip: monoTone, look: cleanLook({ ...PRESETS[1], inputGainDb: 6, seed: 5 }) },
  { name: 'Betacam SP AFM 3 generations, line out', clip: prog, look: cleanLook({ ...PRESETS[0], tape: 'afm', generations: 3 }) },
];

const t0 = Date.now();
const old: Record<string, Print> = (() => { try { return JSON.parse(readFileSync(FILE, 'utf8')).cases; } catch { return {}; } })();
const out: Record<string, Print> = {};
let fails = 0;
console.log('AUDIO chain golden outputs\n');
for (const c of CASES) {
  const p = print(processAudio(c.clip, c.look).clip);
  out[c.name] = p;
  if (record) continue;
  const w = old[c.name];
  if (!w) { console.log(`FAIL  ${c.name}: no recorded output (run with --record once, with MolkeFKIC's OK)`); fails++; continue; }
  if (w.hash === p.hash) { console.log(`PASS  ${c.name}: bit-identical`); continue; }
  let worst = w.blocks.length === p.blocks.length ? 0 : Infinity;
  for (let i = 0; i < w.blocks.length && worst < Infinity; i++) worst = Math.max(worst, Math.abs(w.blocks[i] - p.blocks[i]));
  const ok = worst <= TOL;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}: bytes differ, worst block ${(worst / 100).toFixed(2)} dB (limit ${(TOL / 100).toFixed(2)})`);
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);
if (record) {
  writeFileSync(FILE, JSON.stringify({ note: 'Recorded outputs of the AUDIO chain. Re-record ONLY for a deliberate, owner-approved change to the research or maths (npm run test:audio-golden -- --record).',
    recorded: new Date().toISOString(), block_ms: 50, cases: out }) + '\n');
  console.log(`Recorded ${Object.keys(out).length} outputs to ${FILE} (${secs} s).`);
} else {
  console.log(fails ? `\n${fails} output(s) CHANGED (${secs} s). The sound chain must not change for interface or speed work.` : `\nAll ${CASES.length} audio outputs match (${secs} s).`);
  process.exit(fails ? 1 : 0);
}
