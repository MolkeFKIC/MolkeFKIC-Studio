// TEXTURE panel, dock-history
// Owns the History box and the refresh after every change.
import { historyList } from '../../ui/history';
import { Ctx } from './context';

export function dockHistoryPanel(tex: Ctx) {
  Object.assign(tex, { refreshAll });
  tex.hl = historyList(tex.hist, { changed: () => tex.refreshAll(), foot: () => `${tex.hist.undo.length} steps · Ctrl+Z / Ctrl+Y` });

  tex.fill(tex.histBox, tex.hl.list, tex.hl.foot, tex.row(tex.key('Undo', false, () => { tex.hist.back(); }), tex.key('Redo', false, () => { tex.hist.forward(); })));

  function refreshAll() { if (!tex.s.layers.some((L) => L.id === tex.cur)) tex.cur = tex.s.layers[tex.s.layers.length - 1].id; tex.buildSet(); tex.buildTools(); tex.buildBrush(); tex.buildColour(); tex.buildLayers(); tex.buildPlace(); tex.buildFx(); tex.buildModel(); tex.buildMapBar(); tex.buildView(); tex.buildExport(); tex.buildLight(); tex.buildMat(); tex.buildTrim(); tex.buildAtlas(); tex.buildEra(); tex.buildKit(); tex.hl.fill(); tex.imgData = null; tex.draw(); tex.persist(); tex.lb?.setMouse(); tex.lb?.upload(); }

  // the History list updates itself after every step
  tex.origPush = tex.hist.push.bind(tex.hist);
 tex.hist.push = (l: string) => { tex.origPush(l); queueMicrotask(() => tex.hl.fill()); };
}
