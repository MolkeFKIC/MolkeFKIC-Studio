// TV Chain extra: StudioCG captions keyed into the chain at stage G, like a caption generator feeding the vision
// mixer's keyer. The caption's colours are already video (R'G'B'), so they go straight in; its alpha is the key.
// out = background x (1 - key) + fill x key, on the 720 x 576 Rec. 601 grid, before the 4:2:2 pass (X.caption_key).
import { Planes } from '../planes';
import { W601, H601 } from '../pal';
import { PIC_X0, PIC_W } from '../camera';

/** A caption on the Rec. 601 grid: fill R'G'B' (0-1) and key (0-1), 720 x 576. */
export interface KeyPlanes { w: number; h: number; r: Float32Array; g: Float32Array; b: Float32Array; a: Float32Array }

/** An RGBA caption page (any size: the 1536 x 1152 export, the 1486 x 576 native page, or 720 x 576) onto the
 *  Rec. 601 grid. The 4:3 page fills the 52 µs picture (702 samples) and 576 lines (X.caption_geometry).
 *  Each output sample is the area average of the page pixels under it; fill is averaged with the key as weight
 *  (no dark fringes from the transparent parts). */
export function captionPlanes(data: Uint8ClampedArray | Uint8Array, w: number, h: number): KeyPlanes {
  const n = W601 * H601;
  const out: KeyPlanes = { w: W601, h: H601, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) };
  const sx = w / PIC_W, sy = h / H601;
  for (let y = 0; y < H601; y++) {
    const y0 = y * sy, y1 = (y + 1) * sy;
    for (let x = 0; x < PIC_W; x++) {
      const x0 = x * sx, x1 = (x + 1) * sx;
      let wr = 0, wg = 0, wb = 0, wa = 0, area = 0;
      for (let py = Math.floor(y0); py < Math.ceil(y1); py++) {
        const fy = Math.min(y1, py + 1) - Math.max(y0, py);
        if (fy <= 0 || py >= h) continue;
        for (let px = Math.floor(x0); px < Math.ceil(x1); px++) {
          const fx = Math.min(x1, px + 1) - Math.max(x0, px);
          if (fx <= 0 || px >= w) continue;
          const k = fx * fy, i = (py * w + px) * 4, al = data[i + 3] / 255;
          wr += data[i] / 255 * al * k; wg += data[i + 1] / 255 * al * k; wb += data[i + 2] / 255 * al * k; wa += al * k; area += k;
        }
      }
      const o = y * W601 + PIC_X0 + x;
      out.a[o] = area ? wa / area : 0;
      if (wa > 0) { out.r[o] = wr / wa; out.g[o] = wg / wa; out.b[o] = wb / wa; }
    }
  }
  return out;
}

/** Key a caption over a signal (R'G'B' planes on the 601 grid), in place. */
export function keyIn(sig: Planes, k: KeyPlanes, mix = 1): void {
  for (let i = 0; i < sig.r.length; i++) {
    const a = k.a[i] * mix;
    if (a <= 0) continue;
    sig.r[i] += (k.r[i] - sig.r[i]) * a; sig.g[i] += (k.g[i] - sig.g[i]) * a; sig.b[i] += (k.b[i] - sig.b[i]) * a;
  }
}

/** Two fields of a caption woven into one frame (a 50 fps caption sequence: one picture per field). */
export function weaveKeys(f1: KeyPlanes, f2: KeyPlanes): KeyPlanes {
  const o: KeyPlanes = { w: f1.w, h: f1.h, r: f1.r.slice(), g: f1.g.slice(), b: f1.b.slice(), a: f1.a.slice() };
  for (let y = 1; y < f1.h; y += 2) {
    const s = y * f1.w, e = s + f1.w;
    o.r.set(f2.r.subarray(s, e), s); o.g.set(f2.g.subarray(s, e), s); o.b.set(f2.b.subarray(s, e), s); o.a.set(f2.a.subarray(s, e), s);
  }
  return o;
}

// ---------- reading StudioCG exports: one PNG, several PNGs, or the .zip of a sequence (with its .json) ----------
export interface CaptionSource { name: string; frames: KeyPlanes[]; fps: number; interlaced: boolean; note: string }

/** The files of a .zip (stored or deflated). */
export async function unzip(buf: ArrayBuffer): Promise<{ name: string; data: Uint8Array }[]> {
  const v = new DataView(buf), out: { name: string; data: Uint8Array }[] = [];
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a .zip file.');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let k = 0; k < count; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('The .zip is damaged.');
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nlen));
    const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
    const raw = new Uint8Array(buf, start, csize);
    let data: Uint8Array;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else throw new Error(`${name}: compression type ${method} isn't supported.`);
    if (!name.endsWith('/')) out.push({ name, data });
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

/** Decode a PNG to RGBA (browser). */
export async function decodePng(data: Uint8Array | Blob): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const bmp = await createImageBitmap(data instanceof Blob ? data : new Blob([data as BlobPart], { type: 'image/png' }));
  const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d')!;
  g.drawImage(bmp, 0, 0); bmp.close();
  return g.getImageData(0, 0, c.width, c.height);
}

/** Read a caption from files the person picked: one PNG (a still page), several PNGs (a sequence, in name order),
 *  or a StudioCG .zip (its PNGs plus <Name>.json with fps and interlaced). */
export async function readCaption(files: { name: string; data: Uint8Array }[]): Promise<CaptionSource> {
  let list = files;
  const zipFile = files.find((f) => /\.zip$/i.test(f.name));
  if (zipFile) list = await unzip(zipFile.data.slice().buffer);
  const pngs = list.filter((f) => /\.png$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (!pngs.length) throw new Error('No PNG pictures found. Use a caption export from the CAPTION tab (Export page / Export anim).');
  const side = list.find((f) => /\.json$/i.test(f.name));
  let fps = 25, interlaced = true, note = '';
  if (side) {
    try {
      const j = JSON.parse(new TextDecoder().decode(side.data));
      if (Number(j.fps) > 0) fps = Number(j.fps);
      interlaced = j.interlaced !== false;
      if (j.roll || j.crawl) note = 'a roll or crawl: the exported frames are used as they are';
    } catch { note = 'its .json could not be read, so 25 fps is assumed'; }
  }
  const frames: KeyPlanes[] = [];
  for (const f of pngs) { const d = await decodePng(f.data); frames.push(captionPlanes(d.data, d.width, d.height)); }
  const name = (zipFile?.name ?? pngs[0].name).replace(/(_\d+)?\.(png|zip)$/i, '');
  return { name, frames, fps, interlaced, note };
}

/** The caption for PAL frame f (25 a second): 50 fps sequences weave two pictures; other rates pick the nearest
 *  picture in time; a still is the same every frame. Sequences hold their last picture. */
export function captionAt(c: CaptionSource, f: number): KeyPlanes {
  const n = c.frames.length;
  if (n === 1) return c.frames[0];
  if (c.fps >= 49) { const a = Math.min(n - 1, 2 * f), b = Math.min(n - 1, 2 * f + 1); return a === b ? c.frames[a] : weaveKeys(c.frames[a], c.frames[b]); }
  return c.frames[Math.min(n - 1, Math.floor(f * c.fps / 25 + 1e-6))];
}
