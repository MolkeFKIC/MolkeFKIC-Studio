// TEXTURE panel, dock-view
// Owns the map bar over the picture and the View box.
import { mapInfo } from '../set';
import { Ctx, Shown } from './context';

export function dockViewPanel(tex: Ctx) {
  Object.assign(tex, { buildMapBar, buildView });
  function buildMapBar() {
    const opts: [Shown, string, string][] = [...tex.s.maps.map((m) => [m, mapInfo(m).name, mapInfo(m).help] as [Shown, string, string])];
    if (tex.s.maps.includes('height') || tex.s.maps.includes('normal')) opts.push(['nrm', 'Normal (made)', 'The finished normal map: made from Height, with any extra Normal on top. What export writes.']);
    if (tex.s.maps.length > 1 || tex.s.maps.includes('height')) opts.push(['lit', 'Lit', 'Colour lit by a light over the bumps, shine from roughness: a quick check before the light box']);
    tex.mapBar.replaceChildren(...opts.map(([m, n, h]) => tex.key(n, tex.ui.shown === m, () => { tex.ui.shown = m; tex.saveUi(); tex.imgData = null; tex.buildMapBar(); tex.buildFx(); tex.paintImg(); tex.draw(); }, h, 'small')));
  }

  function buildView() {
    tex.fill(tex.viewBox, tex.row(tex.tick('Tiled view (T)', tex.ui.tiled, (v) => { tex.ui.tiled = v; tex.saveUi(); tex.draw(); }, 'Show copies all round, to check the seams'), tex.key('Fit (F)', false, () => { tex.view.zoom = 1; tex.view.panX = tex.view.panY = 0; tex.draw(); }), tex.key('1:1', false, () => { const G = tex.geom(); tex.view.zoom = tex.view.zoom / G.sc * (devicePixelRatio || 1); tex.draw(); }, 'One texture pixel per screen pixel')),
      ...(tex.ui.shown === 'lit' || tex.ui.shown === 'nrm' || tex.s.maps.includes('height') ? [
        tex.slider({ label: 'Bump strength', min: 0, max: 30, step: 0.5, get: () => tex.s.normalStrength, put: (v) => { tex.hist.once('Bump strength'); tex.s.normalStrength = v; tex.relight(); tex.persist(); }, help: 'How steep Height makes the normal map (exported too)' }),
        tex.slider({ label: 'Light direction', min: 0, max: 360, step: 5, get: () => tex.ui.lightAngle, put: (v) => { tex.ui.lightAngle = v; tex.saveUi(); tex.relight(); }, help: 'Where the light comes from in the Lit view' }),
        tex.slider({ label: 'Light height', min: 5, max: 90, step: 5, get: () => tex.ui.lightHeight, put: (v) => { tex.ui.lightHeight = v; tex.saveUi(); tex.relight(); }, help: 'Low light shows bumps more' })] : []));
  }
}
