// HOME COMPUTER tab: an Aseprite file (.aseprite) of an item, so Unity's own Aseprite importer (com.unity.2d.aseprite)
// or Aseprite itself can open it. One layer: each frame exactly as the machine shows it (layers flattened through its
// colour rules), each frame's own hold as its duration, and the named loops as tags (one set per direction).
// Format: Aseprite's published file spec (github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md).
import { Mode } from './machines';
import { Project, regsFor } from './picture';
import { frameImage, dirNames, perDir, Shape } from './export';

async function zlib(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate'); // 'deflate' is the zlib wrapper (RFC 1950), as the format asks
  const out = new Response(new Blob([data]).stream().pipeThrough(cs));
  return new Uint8Array(await out.arrayBuffer());
}
class W {
  b: number[] = [];
  u8(v: number) { this.b.push(v & 255); }
  u16(v: number) { this.b.push(v & 255, (v >> 8) & 255); }
  i16(v: number) { this.u16(v < 0 ? v + 65536 : v); }
  u32(v: number) { this.b.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255); }
  zeros(n: number) { for (let i = 0; i < n; i++) this.b.push(0); }
  str(s: string) { const e = new TextEncoder().encode(s); this.u16(e.length); for (const c of e) this.b.push(c); }
  bytes(a: Uint8Array) { for (const c of a) this.b.push(c); }
}
const chunk = (type: number, body: W) => { const w = new W(); w.u32(body.b.length + 6); w.u16(type); w.b.push(...body.b); return w.b; };

export async function aseprite(p: Project, mo: Mode, sh: Shape): Promise<Uint8Array> {
  const n = p.frames.length, per = perDir(p), dirs = p.make === 'unit' ? Math.max(1, p.dirs) : 1;
  const imgs = p.frames.map((_, k) => frameImage(p, mo, k, 0, sh));
  const fw = imgs[0].width, fh = imgs[0].height;
  const frames: number[][] = [];
  for (let k = 0; k < n; k++) {
    const chunks: number[][] = [];
    if (k === 0) {
      const pal = regsFor(p, mo).map((c) => mo.m.rgb(c));
      if (pal.length) {
      const pw = new W(); pw.u32(pal.length); pw.u32(0); pw.u32(pal.length - 1); pw.zeros(8);
      for (const c of pal) { pw.u16(0); pw.u8(c[0]); pw.u8(c[1]); pw.u8(c[2]); pw.u8(255); }
      chunks.push(chunk(0x2019, pw));
      }
      const lw = new W(); lw.u16(3); lw.u16(0); lw.u16(0); lw.u16(0); lw.u16(0); lw.u16(0); lw.u8(255); lw.zeros(3); lw.str(p.name || 'Picture');
      chunks.push(chunk(0x2004, lw));
      const tags: { name: string; from: number; to: number; dir: number }[] = [];
      const names = dirNames(p.dirs);
      for (let d = 0; d < dirs; d++) for (const t of p.tags ?? []) tags.push({ name: dirs > 1 ? `${t.name}_${names[d]}` : t.name, from: d * per + t.from, to: d * per + t.to, dir: t.mode === 'pingpong' ? 2 : 0 });
      if (!p.tags?.length && dirs > 1) for (let d = 0; d < dirs; d++) tags.push({ name: names[d], from: d * per, to: d * per + per - 1, dir: 0 });
      if (tags.length) {
        const tw = new W(); tw.u16(tags.length); tw.zeros(8);
        for (const t of tags) { tw.u16(t.from); tw.u16(t.to); tw.u8(t.dir); tw.u16(0); tw.zeros(6); tw.u8(0); tw.u8(0); tw.u8(0); tw.u8(0); tw.str(t.name); }
        chunks.push(chunk(0x2018, tw));
      }
    }
    const raw = new Uint8Array(imgs[k].data.buffer.slice(0));
    const cw = new W(); cw.u16(0); cw.i16(0); cw.i16(0); cw.u8(255); cw.u16(2); cw.i16(0); cw.zeros(5); cw.u16(fw); cw.u16(fh); cw.bytes(await zlib(raw));
    chunks.push(chunk(0x2005, cw));
    const body = chunks.flat(), hold = Math.max(1, p.holds?.[k % per] ?? p.hold);
    const fwr = new W(); fwr.u32(16 + body.length); fwr.u16(0xf1fa); fwr.u16(chunks.length); fwr.u16(hold * 20); fwr.zeros(2); fwr.u32(chunks.length);
    frames.push([...fwr.b, ...body]);
  }
  const h = new W(), total = 128 + frames.reduce((s, f) => s + f.length, 0);
  h.u32(total); h.u16(0xa5e0); h.u16(n); h.u16(fw); h.u16(fh); h.u16(32); h.u32(1); h.u16(p.hold * 20); h.u32(0); h.u32(0);
  h.u8(0); h.zeros(3); h.u16(0); h.u8(1); h.u8(1); h.i16(0); h.i16(0); h.u16(16); h.u16(16); h.zeros(84);
  const out = new Uint8Array(total); out.set(h.b, 0); let o = 128;
  for (const f of frames) { out.set(f, o); o += f.length; }
  return out;
}
