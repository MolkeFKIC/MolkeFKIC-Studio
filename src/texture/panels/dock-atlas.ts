// TEXTURE panel, dock-atlas
// Owns the Atlas box: pack pictures into one sheet.
import { AtlasPic, pack, atlasPicture } from '../trim';
import { newLayer, planeOf, nv } from '../set';
import { Ctx } from './context';

export function dockAtlasPanel(tex: Ctx) {
  Object.assign(tex, { buildAtlas, picOf, packNow, scalePic });
  tex.atlasPics = [];
  tex.atlasPad = 8;

  function buildAtlas() {
    tex.fill(tex.atlasBox,
      tex.el('div', { class: 'hint' }, 'Several small props or decals on one sheet: one material, one draw call. Pictures are packed tallest first with padding; edge pixels are repeated into the padding so mipmaps never bleed between parts. The export writes a .atlas.json with every part\'s place.'),
      tex.row(tex.key('Add pictures…', false, () => { const i = tex.el('input', { type: 'file', accept: 'image/*', multiple: true }) as HTMLInputElement; i.onchange = async () => { for (const f of Array.from(i.files ?? [])) tex.atlasPics.push(await tex.picOf(f)); tex.buildAtlas(); }; i.click(); }, 'Pick the pictures to pack'),
        ...(tex.atlasPics.length ? [tex.key('Clear list', false, () => { tex.atlasPics = []; tex.buildAtlas(); })] : [])),
      ...(tex.atlasPics.length ? [tex.el('div', { class: 'small' }, tex.atlasPics.map((p) => `${p.name} (${p.w}×${p.h})`).join(', '))] : []),
      tex.slider({ label: 'Padding (px)', min: 0, max: 32, step: 1, get: () => tex.atlasPad, put: (v) => { tex.atlasPad = v; }, help: '8-16 px keeps mipmaps clean' }),
      tex.row(tex.key('Pack onto a new layer', false, tex.packNow, 'Pack them into this sheet', 'red'),
        ...(tex.s.atlas?.length ? [tex.key('Forget the parts', false, () => { tex.step('Cleared atlas'); tex.s.atlas = []; tex.buildAtlas(); tex.draw(); })] : [])),
      ...(tex.s.atlas?.length ? [tex.el('div', { class: 'small' }, `${tex.s.atlas.length} parts on the sheet (pink outlines).`)] : []));
  }

  async function picOf(f: File): Promise<AtlasPic> {
    const bm = await createImageBitmap(f), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const q = c.getContext('2d')!; q.drawImage(bm, 0, 0);
    const d = q.getImageData(0, 0, c.width, c.height).data, rgba = new Float32Array(d.length); for (let i = 0; i < d.length; i++) rgba[i] = d[i] / 255;
    return { name: f.name.replace(/\.[^.]+$/, ''), w: c.width, h: c.height, rgba };
  }

  function packNow() {
    if (!tex.atlasPics.length) { tex.status('Add some pictures first.', true); return; }
    // shrink them all together until they fit
    let k = 1, items = null as ReturnType<typeof pack>, pics = tex.atlasPics;
    for (let tries = 0; tries < 40; tries++) {
      pics = tex.atlasPics.map((p) => k === 1 ? p : tex.scalePic(p, k));
      items = pack(pics, tex.s.w, tex.s.h, tex.atlasPad); if (items) break; k *= 0.9;
    }
    if (!items) { tex.status('They don\'t fit even small: make the sheet bigger.', true); return; }
    tex.step('Packed an atlas');
    const L = newLayer(tex.s, 'Atlas'); planeOf(tex.s, L, 'color').fromFloat(atlasPicture(pics, items, tex.s.w, tex.s.h, tex.atlasPad));
    tex.s.layers.splice(tex.s.layers.findIndex((x) => x.id === tex.cur) + 1, 0, L); tex.cur = L.id; tex.s.atlas = items;
    L.ver = nv(); tex.dropComp(); tex.refreshAll();
    tex.status(`Packed ${items.length} pictures${k < 1 ? ` at ${Math.round(k * 100)} % size so they fit` : ''}.`);
  }

  function scalePic(p: AtlasPic, k: number): AtlasPic {
    const w = Math.max(1, Math.round(p.w * k)), h = Math.max(1, Math.round(p.h * k)), o = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const sx = Math.min(p.w - 1, Math.floor((x + 0.5) / k)), sy = Math.min(p.h - 1, Math.floor((y + 0.5) / k)); for (let c = 0; c < 4; c++) o[(y * w + x) * 4 + c] = p.rgba[(sy * p.w + sx) * 4 + c]; }
    return { name: p.name, w, h, rgba: o };
  }
}
