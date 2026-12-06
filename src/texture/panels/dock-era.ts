// TEXTURE panel, dock-era
// Owns the Era box: period colour limits and the era look.
import { eraById, memoryLine, applyEra, ERAS } from '../era';
import { rgbHex } from '../composite';
import { newLayer, planeOf, nv, resizeSet } from '../set';
import { Ctx } from './context';

export function dockEraPanel(tex: Ctx) {
  Object.assign(tex, { buildEra });
  function buildEra() {
    const era = eraById(tex.s.era);
    const m = era ? memoryLine(era, tex.s.w, tex.s.h) : null;
    let pal: number[][] | null = null;
    if (era?.colours) { pal = applyEra(tex.compOf('color'), Math.min(tex.s.w, tex.s.w), tex.s.h, era).palette; }
    tex.fill(tex.eraBox,
      tex.select('Era', [['', 'Open colour (no limits)'], ...ERAS.map((e) => [e.id, e.name] as [string, string])], tex.s.era ?? '', (v) => { tex.step(v ? 'Era look' : 'Open colour'); tex.s.era = v || undefined; tex.eraCache = null; tex.imgData = null; tex.buildEra(); tex.paintImg(); tex.draw(); tex.persist(); }, 'Lock the colours to how a console or engine stored them. Painting stays full colour underneath; the view and the export show the era.'),
      ...(era ? [tex.el('div', { class: 'hint' }, era.help),
        tex.el('div', { class: m!.over ? 'small warn' : 'small' }, `Memory: ${m!.text}`),
        tex.tick('Show the era look', tex.eraView, (v) => { tex.eraView = v; tex.imgData = null; tex.paintImg(); tex.draw(); }, 'Off: see your full-colour painting'),
        ...(pal ? [tex.el('div', { class: 'tex-pal' }, ...pal.map((c) => tex.el('span', { title: rgbHex(c), style: `background:${rgbHex(c)}`, onclick: () => { tex.ui.fg = c.slice(); tex.saveUi(); tex.buildColour(); } })))] : []),
        tex.row(tex.key('Bake into a layer', false, () => { tex.step('Baked the era colours'); const L = newLayer(tex.s, `Era: ${era.name}`); planeOf(tex.s, L, 'color').fromFloat(applyEra(tex.compOf('color'), tex.s.w, tex.s.h, era).rgba); tex.s.layers.push(L); tex.cur = L.id; L.ver = nv(); tex.dropComp(); tex.refreshAll(); }, 'Flatten the era colours onto a new top layer to touch up pixel by pixel'),
          ...(tex.s.w > era.maxSize || tex.s.h > era.maxSize ? [tex.key(`Resize to ${Math.min(era.maxSize, tex.s.w)} x ${Math.min(era.maxSize, tex.s.h)}`, false, () => { tex.step('Resized for the era'); resizeSet(tex.s, Math.min(era.maxSize, tex.s.w), Math.min(era.maxSize, tex.s.h)); tex.afterSizeChange(); })] : []))] : []));
  }
}
