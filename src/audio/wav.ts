// AUDIO tab: reading and writing WAV files. Reads 8/16/24/32-bit PCM and 32/64-bit float, any rate, any number of
// channels (WAVE_FORMAT_EXTENSIBLE too). Writes 16- or 24-bit PCM, with TPDF dither on the way to 16 bits so quiet
// tails don't buzz (seeded, so the same input always gives the same file).
import { Noise } from './dsp';

export interface Clip { rate: number; channels: Float64Array[]; name?: string }

export function readWav(bytes: Uint8Array): Clip {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (bytes.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file (no RIFF/WAVE header).');
  let fmt = 0, chans = 0, rate = 0, bits = 0, data = -1, dataLen = 0;
  for (let o = 12; o + 8 <= bytes.length;) {
    const id = tag(o), len = v.getUint32(o + 4, true);
    if (id === 'fmt ') {
      fmt = v.getUint16(o + 8, true); chans = v.getUint16(o + 10, true); rate = v.getUint32(o + 12, true); bits = v.getUint16(o + 22, true);
      if (fmt === 0xfffe && len >= 40) fmt = v.getUint16(o + 32, true); // extensible: the real format is the GUID's first word
    } else if (id === 'data') { data = o + 8; dataLen = Math.min(len, bytes.length - data); break; }
    o += 8 + len + (len & 1);
  }
  if (!rate || data < 0) throw new Error('WAV file has no fmt or data chunk.');
  if (!((fmt === 1 && [8, 16, 24, 32].includes(bits)) || (fmt === 3 && (bits === 32 || bits === 64))))
    throw new Error(`WAV format not supported (format ${fmt}, ${bits}-bit). Save it as 16- or 24-bit PCM.`);
  const bps = bits / 8, n = Math.floor(dataLen / (bps * chans));
  const channels = Array.from({ length: chans }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < chans; c++) {
    const o = data + (i * chans + c) * bps;
    let x: number;
    if (fmt === 3) x = bits === 32 ? v.getFloat32(o, true) : v.getFloat64(o, true);
    else if (bits === 8) x = (bytes[o] - 128) / 128;
    else if (bits === 16) x = v.getInt16(o, true) / 32768;
    else if (bits === 24) x = ((bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16)) << 8 >> 8) / 8388608;
    else x = v.getInt32(o, true) / 2147483648;
    channels[c][i] = x;
  }
  return { rate, channels };
}

export function writeWav(clip: Clip, bits: 16 | 24 = 16, seed = 1): Uint8Array {
  const ch = clip.channels.length, n = clip.channels[0]?.length ?? 0, bps = bits / 8;
  const len = n * ch * bps, buf = new ArrayBuffer(44 + len), v = new DataView(buf), b = new Uint8Array(buf);
  const w = (o: number, t: string) => { for (let i = 0; i < 4; i++) b[o + i] = t.charCodeAt(i); };
  w(0, 'RIFF'); v.setUint32(4, 36 + len, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, ch, true); v.setUint32(24, clip.rate, true); v.setUint32(28, clip.rate * ch * bps, true); v.setUint16(32, ch * bps, true);
  v.setUint16(34, bits, true); w(36, 'data'); v.setUint32(40, len, true);
  const noise = new Noise(seed), full = bits === 16 ? 32768 : 8388608;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    let x = clip.channels[c][i] * full;
    if (bits === 16) x += noise.uniform() - noise.uniform(); // TPDF dither, +/- 1 LSB
    const q = Math.max(-full, Math.min(full - 1, Math.round(x)));
    const o = 44 + (i * ch + c) * bps;
    if (bits === 16) v.setInt16(o, q, true);
    else { b[o] = q & 255; b[o + 1] = (q >> 8) & 255; b[o + 2] = (q >> 16) & 255; }
  }
  return b;
}
