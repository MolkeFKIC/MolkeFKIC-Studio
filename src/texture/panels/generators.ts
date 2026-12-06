// TEXTURE panel, generators (ticket T9)
// Owns the Generators box: pick a built-in generator, set its sliders and colours, and make it on a new material
// layer. The box comes from console-boxes.ts (group Bake and generate).
import { GENERATORS, GenSettings, GEN_MAPS, defaultSettings, findGenerator, addGeneratorLayer, settingsFromJson, settingsToJson } from '../gen';
import { mapInfo } from '../set';
import { Ctx } from './context';

const STORE = 'fkic.texture.generators';
function load(): GenSettings {
  try { const st = settingsFromJson(localStorage.getItem(STORE) ?? ''); if (st) return st; } catch { /* no storage: start fresh */ }
  return defaultSettings(GENERATORS[0].id);
}

export function generatorsPanel(tex: Ctx) {
  let st = load();
  const box = tex.genBox;
  const save = () => { try { localStorage.setItem(STORE, settingsToJson(st)); } catch { /* storage full or missing */ } };
  const pick = (id: string) => { const keep = { seed: st.seed, fg: st.fg, bg: st.bg, into: st.into, invert: st.invert }; st = { ...defaultSettings(id), ...keep }; save(); build(); };
  function build() {
    const g = findGenerator(st.gen)!;
    tex.fill(box,
      tex.select('Generator', GENERATORS.map((x) => [x.id, x.name] as [string, string]), g.id, pick, `${GENERATORS.length} built-in generators. They all tile, and the same settings always make the same pixels.`),
      tex.el('div', { class: 'hint' }, g.help),
      ...g.params.map((q) => tex.slider({ label: q.label, min: q.min, max: q.max, step: q.step, get: () => st.p[q.k], put: (v) => { st.p[q.k] = v; save(); }, help: q.help ?? q.label })),
      tex.slider({ label: 'Seed', min: 1, max: 999, step: 1, get: () => st.seed, put: (v) => { st.seed = v; save(); }, help: 'Another number gives another random layout.' }),
      tex.tick('Invert', st.invert, (v) => { st.invert = v; save(); }, 'Swap black and white'),
      tex.colourIn('Dark colour', st.bg, (v) => { st.bg = v; save(); }, 'The Colour map shows this where the pattern is black'),
      tex.colourIn('Light colour', st.fg, (v) => { st.fg = v; save(); }, 'The Colour map shows this where the pattern is white'),
      tex.el('div', { class: 'small' }, 'Write into:'),
      tex.el('div', { class: 'row wrap' }, ...GEN_MAPS.map((m) => tex.tick(mapInfo(m).short, st.into.includes(m), (v) => { st.into = GEN_MAPS.filter((x) => x === m ? v : st.into.includes(x)); save(); }, `${mapInfo(m).name}. The grey pattern goes in as it is; Colour runs between your two colours.`))),
      tex.row(tex.key('Make on a new layer', false, make, 'Adds the pattern as a new material layer on top. Switch the Layers box to Materials to edit it.', 'red')));
  }
  function make() {
    const todo = st.into.filter((m) => tex.s.maps.includes(m));
    if (!todo.length) { tex.status('None of the ticked maps is switched on in this set.', true); return; }
    tex.step(findGenerator(st.gen)!.name);
    const L = addGeneratorLayer(tex.s, st);
    if (!L) return;
    tex.cur = L.id; tex.editMask = false; tex.changed(todo); tex.refreshAll();
  }
  build();
  return { box, build, make };
}
