// TV Chain: reading (and writing) OpenEXR pictures, the format the game's capture tool saves
// (docs/contracts/capture-contract.md: scanline, ZIP, half float R G B A, linear light).
// Supported: scanline files with NONE, RLE, ZIPS or ZIP compression and HALF / FLOAT / UINT channels.
// Not supported (a clear error says so): tiled or multi-part files, PIZ / PXR24 / B44 / DWA compression.

export interface LinearImage {
  width: number; height: number;
  /** linear light, one plane per colour, row 0 = top */
  r: Float32Array; g: Float32Array; b: Float32Array;
  /** where it came from, for the Run Log */
  source: string;
  /** true when values above 1.0 survive (EXR), false for display pictures (PNG, JPEG) */
  hdr: boolean;
}

const COMPRESSION = ['NONE', 'RLE', 'ZIPS', 'ZIP', 'PIZ', 'PXR24', 'B44', 'B44A', 'DWAA', 'DWAB'];
const LINES_PER_BLOCK: Record<number, number> = { 0: 1, 1: 1, 2: 1, 3: 16 };

// ---------- half floats ----------
const HALF = (() => {
  const t = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x3ff;
    t[h] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
  }
  return t;
})();
function toHalf(v: number): number {
  const f = new Float32Array([v]), u = new Uint32Array(f.buffer)[0];
  const s = (u >>> 16) & 0x8000; let e = ((u >>> 23) & 0xff) - 127 + 15; let m = u & 0x7fffff;
  if (e >= 31) return s | 0x7c00;
  if (e <= 0) { if (e < -10) return s; m |= 0x800000; const sh = 14 - e; return s | ((m + (1 << (sh - 1))) >> sh); }
  const r = s | (e << 10) | (m >> 13);
  return (m & 0x1000) ? r + 1 : r; // round half up on the dropped bits
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate');
  const out = new Response(new Blob([data]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}
async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const out = new Response(new Blob([data]).stream().pipeThrough(cs));
  return new Uint8Array(await out.arrayBuffer());
}

/** EXR's ZIP/RLE pre-step, undone: delta-decode the bytes, then put the two interleaved halves back. */
function unpredict(t: Uint8Array): Uint8Array {
  for (let i = 1; i < t.length; i++) t[i] = (t[i - 1] + t[i] - 128) & 0xff;
  const out = new Uint8Array(t.length), half = (t.length + 1) >> 1;
  for (let i = 0, j = 0; j < t.length; i++) {
    out[j++] = t[i];
    if (j < t.length) out[j++] = t[half + i];
  }
  return out;
}
function predict(raw: Uint8Array): Uint8Array {
  const t = new Uint8Array(raw.length), half = (raw.length + 1) >> 1;
  for (let i = 0, j = 0; j < raw.length; i++) {
    t[i] = raw[j++];
    if (j < raw.length) t[half + i] = raw[j++];
  }
  let p = t[0];
  for (let i = 1; i < t.length; i++) { const d = (t[i] - p + 128 + 256) & 0xff; p = t[i]; t[i] = d; }
  return t;
}
function unRle(src: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size); let i = 0, o = 0;
  while (i < src.length && o < size) {
    const c = (src[i] << 24) >> 24; i++;
    if (c < 0) { for (let k = 0; k < -c; k++) out[o++] = src[i++]; }
    else { const v = src[i++]; for (let k = 0; k <= c; k++) out[o++] = v; }
  }
  return out;
}

interface Channel { name: string; type: number; xs: number; ys: number }

/** Read an EXR file into linear R, G, B planes (alpha ignored, as the capture contract says). */
export async function readExr(buf: ArrayBuffer, name = 'picture.exr'): Promise<LinearImage> {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  if (dv.getUint32(0, true) !== 20000630) throw new Error(`${name} is not an OpenEXR file.`);
  const flags = dv.getUint32(4, true);
  if (flags & 0x200) throw new Error(`${name} is a tiled EXR. Save it as scanline (the capture tool already does).`);
  if (flags & 0x1000) throw new Error(`${name} is a multi-part EXR. Save a single-part file.`);
  let p = 8;
  const str = () => { let s = ''; while (u8[p]) s += String.fromCharCode(u8[p++]); p++; return s; };
  let channels: Channel[] = [], compression = 0, dw = [0, 0, 0, 0];
  for (;;) {
    const an = str(); if (!an) break;
    const at = str(); const size = dv.getInt32(p, true); p += 4; const end = p + size;
    if (an === 'channels' && at === 'chlist') {
      while (u8[p]) {
        const cn = str(); const type = dv.getInt32(p, true);
        const xs = dv.getInt32(p + 8, true), ys = dv.getInt32(p + 12, true); p += 16;
        channels.push({ name: cn, type, xs, ys });
      }
    } else if (an === 'compression') compression = u8[p];
    else if (an === 'dataWindow') dw = [0, 4, 8, 12].map((o) => dv.getInt32(p + o, true));
    p = end;
  }
  const lpb = LINES_PER_BLOCK[compression];
  if (lpb === undefined) throw new Error(`${name} uses ${COMPRESSION[compression] ?? 'unknown'} compression. Save it with ZIP (the capture tool's default) or no compression.`);
  if (channels.some((c) => c.xs !== 1 || c.ys !== 1)) throw new Error(`${name} has sub-sampled channels, which aren't supported.`);
  const width = dw[2] - dw[0] + 1, height = dw[3] - dw[1] + 1;
  const bytes = (t: number) => (t === 1 ? 2 : 4);
  const lineBytes = channels.reduce((s, c) => s + bytes(c.type) * width, 0);
  const planes = new Map<string, Float32Array>();
  for (const c of channels) planes.set(c.name, new Float32Array(width * height));
  const blocks = Math.ceil(height / lpb);
  for (let bi = 0; bi < blocks; bi++) {
    const off = Number(dv.getBigUint64(p + bi * 8, true));
    const y0 = dv.getInt32(off, true) - dw[1], size = dv.getInt32(off + 4, true);
    const lines = Math.min(lpb, height - y0);
    const want = lineBytes * lines;
    let data = u8.subarray(off + 8, off + 8 + size);
    if (size < want) {
      if (compression === 1) data = unpredict(unRle(data, want));
      else if (compression >= 2) data = unpredict(await inflate(data));
    }
    const bdv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let q = 0;
    for (let l = 0; l < lines; l++) {
      const row = (y0 + l) * width;
      for (const c of channels) {
        const pl = planes.get(c.name)!;
        for (let x = 0; x < width; x++) {
          if (c.type === 1) { pl[row + x] = HALF[bdv.getUint16(q, true)]; q += 2; }
          else if (c.type === 2) { pl[row + x] = bdv.getFloat32(q, true); q += 4; }
          else { pl[row + x] = bdv.getUint32(q, true); q += 4; }
        }
      }
    }
  }
  const pick = (n: string) => planes.get(n) ?? planes.get(n.toLowerCase()) ?? planes.get('Y');
  const r = pick('R'), g = pick('G'), b = pick('B');
  if (!r || !g || !b) throw new Error(`${name} has no R, G, B (or Y) channels. It has: ${channels.map((c) => c.name).join(', ')}.`);
  for (const pl of [r, g, b]) for (let i = 0; i < pl.length; i++) if (!Number.isFinite(pl[i])) pl[i] = 0;
  return { width, height, r, g, b, source: name, hdr: true };
}

/** Write linear R, G, B as a scanline half-float ZIP EXR (the same layout the capture tool writes, minus alpha). */
export async function writeExr(img: LinearImage): Promise<Uint8Array> {
  const { width, height } = img;
  const enc = new TextEncoder();
  const parts: number[] = [];
  const push = (...b: number[]) => { for (const v of b) parts.push(v); };
  const i32 = (v: number) => push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255);
  const f32 = (v: number) => { const a = new Uint8Array(new Float32Array([v]).buffer); push(...a); };
  const s = (t: string) => { push(...enc.encode(t), 0); };
  const attr = (n: string, t: string, body: number[]) => { s(n); s(t); i32(body.length); push(...body); };
  const bytesOf = (fn: () => void) => { const save = parts.length; fn(); return parts.splice(save); };
  i32(20000630); i32(2);
  attr('channels', 'chlist', bytesOf(() => { for (const c of ['B', 'G', 'R']) { s(c); i32(1); i32(0); i32(1); i32(1); } push(0); }));
  attr('compression', 'compression', [3]);
  const box = bytesOf(() => { i32(0); i32(0); i32(width - 1); i32(height - 1); });
  attr('dataWindow', 'box2i', box); attr('displayWindow', 'box2i', box);
  attr('lineOrder', 'lineOrder', [0]);
  attr('pixelAspectRatio', 'float', bytesOf(() => f32(1)));
  attr('screenWindowCenter', 'v2f', bytesOf(() => { f32(0); f32(0); }));
  attr('screenWindowWidth', 'float', bytesOf(() => f32(1)));
  push(0);
  const header = Uint8Array.from(parts);
  const blocks = Math.ceil(height / 16);
  const chunks: Uint8Array[] = [];
  for (let bi = 0; bi < blocks; bi++) {
    const y0 = bi * 16, lines = Math.min(16, height - y0);
    const raw = new Uint8Array(lines * width * 6); const rdv = new DataView(raw.buffer); let q = 0;
    for (let l = 0; l < lines; l++) for (const pl of [img.b, img.g, img.r]) for (let x = 0; x < width; x++) {
      rdv.setUint16(q, toHalf(pl[(y0 + l) * width + x]), true); q += 2;
    }
    let data = await deflate(predict(raw));
    if (data.length >= raw.length) data = raw;
    const c = new Uint8Array(8 + data.length); const cdv = new DataView(c.buffer);
    cdv.setInt32(0, y0, true); cdv.setInt32(4, data.length, true); c.set(data, 8);
    chunks.push(c);
  }
  const tableLen = blocks * 8;
  const total = header.length + tableLen + chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total); const odv = new DataView(out.buffer);
  out.set(header, 0);
  let off = header.length + tableLen;
  chunks.forEach((c, i) => { odv.setBigUint64(header.length + i * 8, BigInt(off), true); out.set(c, off); off += c.length; });
  return out;
}
