// TEXTURE panel, dock-trim
// Owns the Trim box: trim strips and baking them.
import { PROFILES, evenStrips, trimHeight } from '../trim';
import { MAPS, newLayer, planeOf, nv } from '../set';
import { Ctx } from './context';

export function dockTrimPanel(tex: Ctx) {
  Object.assign(tex, { buildTrim, setTrimTiling, resizeStrip, restack, bakeTrim });
  function buildTrim() {
    const T = tex.s.trims ?? [];
    const rows: Node[] = T.map((st, k) => tex.el('div', { class: 'tex-strip' },
      tex.el('input', { type: 'text', value: st.name, title: 'Strip name (the Blender add-on shows it)', onchange: (e: Event) => { st.name = (e.target as HTMLInputElement).value; tex.persist(); tex.draw(); } }),
      tex.el('input', { type: 'number', min: 2, max: tex.s.h, value: st.y1 - st.y0, title: 'Height in pixels', onchange: (e: Event) => { tex.step('Strip height'); tex.resizeStrip(k, Math.max(2, +(e.target as HTMLInputElement).value)); } }),
      (() => { const sl = tex.el('select', { title: 'Edge shape baked into Height' }) as HTMLSelectElement; for (const [v, n] of PROFILES) { const o = tex.el('option', { value: v }, n) as HTMLOptionElement; o.selected = v === st.profile; sl.append(o); } sl.onchange = () => { tex.step('Strip edge'); st.profile = sl.value as typeof st.profile; tex.buildTrim(); }; return sl; })(),
      tex.el('button', { class: 'nudge', title: 'Remove this strip', onclick: () => { tex.step('Removed a strip'); T.splice(k, 1); tex.restack(); } }, '×')));
    tex.fill(tex.trimBox,
      tex.el('div', { class: 'hint' }, 'Strips that tile sideways: skirting, mouldings, panels, pipes, window frames. Paint across the whole width (the sheet wraps sideways), bake each strip\'s edge into Height, and in Blender snap faces onto a strip with the add-on.'),
      tex.row(tex.key('4 even strips', false, () => { tex.step('Trim strips'); tex.s.trims = evenStrips(tex.s.h, 4); tex.setTrimTiling(); }), tex.key('8 even strips', false, () => { tex.step('Trim strips'); tex.s.trims = evenStrips(tex.s.h, 8); tex.setTrimTiling(); }),
        tex.key('+ Strip', false, () => { tex.step('Added a strip'); const t2 = tex.s.trims ??= []; const last = t2[t2.length - 1]; const y0 = last ? last.y1 : 0; if (y0 >= tex.s.h) { tex.status('The strips already fill the sheet: make one smaller first.', true); tex.hist.drop(); return; } t2.push({ name: `Strip ${t2.length + 1}`, y0, y1: Math.min(tex.s.h, y0 + Math.round(tex.s.h / 8)), profile: 'bevel', bevel: 6, depth: 0.25 }); tex.setTrimTiling(); })),
      ...(T.length ? [tex.el('div', { class: 'small' }, 'Name · height px · edge'), ...rows,
        tex.slider({ label: 'Bevel width (px)', min: 1, max: 64, step: 1, get: () => T[0]?.bevel ?? 6, put: (v) => { for (const st of T) st.bevel = v; }, help: 'How wide the bevelled or rounded edge is' }),
        tex.slider({ label: 'Edge depth', min: 0, max: 0.5, step: 0.01, get: () => T[0]?.depth ?? 0.25, put: (v) => { for (const st of T) st.depth = v; }, help: 'How deep the edges go in Height' }),
        tex.row(tex.key('Bake edges into Height', false, tex.bakeTrim, 'Writes the strips\' edge shapes into a Height layer (makes a normal map in the game)', 'red'), tex.key('Clear strips', false, () => { tex.step('Cleared strips'); tex.s.trims = []; tex.buildTrim(); tex.draw(); }))] : []));
  }

  function setTrimTiling() { if (tex.s.tile === 'none' || tex.s.tile === 'y') tex.s.tile = 'x'; tex.refreshAll(); }

  function resizeStrip(k: number, hpx: number) { const T = tex.s.trims!; T[k].y1 = T[k].y0 + hpx; tex.restack(); }

  function restack() { let y = 0; for (const st of tex.s.trims ?? []) { const h = st.y1 - st.y0; st.y0 = y; st.y1 = Math.min(tex.s.h, y + h); y = st.y1; } tex.s.trims = (tex.s.trims ?? []).filter((st) => st.y1 > st.y0); tex.buildTrim(); tex.draw(); tex.persist(); }

  function bakeTrim() {
    tex.step('Baked trim edges');
    if (!tex.s.maps.includes('height')) tex.s.maps = MAPS.map((m) => m.id).filter((id) => tex.s.maps.includes(id) || id === 'height');
    let L = tex.s.layers.find((x) => x.name === 'Trim edges' && x.kind === 'paint');
    if (!L) { L = newLayer(tex.s, 'Trim edges'); tex.s.layers.splice(0, 0, L); }
    planeOf(tex.s, L, 'height').fromFloat(trimHeight(tex.s)); L.ver = nv(); tex.dropComp(); tex.refreshAll();
    tex.status('Edges baked into the "Trim edges" layer at the bottom. Look at Normal (made) or Lit. Paint your detail on layers above it.');
  }
}
