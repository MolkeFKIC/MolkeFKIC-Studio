// TEXTURE panel, flatten
// Owns the flattened maps: composite the layers, the normal and lit previews, the era view, and the on-screen picture.
import { MapId } from '../set';
import { composite } from '../composite';
import { Rect, clipRect } from '../plane';
import { finalNormal } from '../maps';
import { eraById, applyEra } from '../era';
import { Ctx } from './context';

export function flattenPanel(tex: Ctx) {
  Object.assign(tex, { dropComp, changed, shownData, litPreview, paintImg });
  tex.comp = {};

  tex.nrm = null;
  tex.lit = null;

  tex.img = document.createElement('canvas');
  tex.ig = tex.img.getContext('2d')!;

  tex.imgData = null;

  tex.eraCache = null;
  tex.eraView = true;

  function dropComp() { tex.comp = {}; tex.nrm = null; tex.lit = null; tex.imgData = null; tex.eraCache = null; }

  tex.compOf = (m: MapId) => { let c = tex.comp[m]; if (!c) { c = new Float32Array(tex.s.w * tex.s.h * 4); composite(tex.s, m, c); tex.comp[m] = c; } return c; };

  /** Something changed in `maps` inside `r`: flatten that part again and redraw. */
  function changed(maps: MapId[], r: Rect | null = null) {
    const R = r ? clipRect(r, tex.s.w, tex.s.h) : { x: 0, y: 0, w: tex.s.w, h: tex.s.h }; if (!R) return;
    for (const m of maps) if (tex.comp[m]) composite(tex.s, m, tex.comp[m]!, R);
    if (maps.includes('color')) tex.eraCache = null;
    if (maps.some((m) => m === 'height' || m === 'normal' || m === 'color' || m === 'rough' || m === 'metal' || m === 'ao')) { tex.nrm = null; tex.lit = null; }
    tex.paintImg(R); tex.draw(); tex.persist(); tex.lb?.dirty();
  }

  function shownData(): Float32Array {
    const sh = tex.ui.shown;
    if (sh === 'nrm') return tex.nrm ??= finalNormal(tex.s, { height: tex.s.maps.includes('height') ? tex.compOf('height') : undefined, normal: tex.s.maps.includes('normal') ? tex.compOf('normal') : undefined }) ?? tex.flatNormal();
    if (sh === 'lit') return tex.lit ??= tex.litPreview();
    return tex.compOf(sh);
  }

  tex.flatNormal = () => { const f = new Float32Array(tex.s.w * tex.s.h * 4); for (let i = 0; i < f.length; i += 4) { f[i] = 0.5; f[i + 1] = 0.5; f[i + 2] = 1; f[i + 3] = 1; } return f; };

  /** A quick lit look in 2D: the colour lit by one light over the normal map, shininess from roughness. */
  function litPreview(): Float32Array {
    const col = tex.compOf('color'), n = finalNormal(tex.s, { height: tex.s.maps.includes('height') ? tex.compOf('height') : undefined, normal: tex.s.maps.includes('normal') ? tex.compOf('normal') : undefined });
    const ro = tex.s.maps.includes('rough') ? tex.compOf('rough') : null, me = tex.s.maps.includes('metal') ? tex.compOf('metal') : null, ao = tex.s.maps.includes('ao') ? tex.compOf('ao') : null;
    const a = tex.ui.lightAngle * Math.PI / 180, e = tex.ui.lightHeight * Math.PI / 180;
    const L = [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)], H = [L[0] / 2, L[1] / 2, (L[2] + 1) / 2], hl = Math.hypot(H[0], H[1], H[2]); H[0] /= hl; H[1] /= hl; H[2] /= hl;
    const out = new Float32Array(tex.s.w * tex.s.h * 4);
    for (let i = 0; i < tex.s.w * tex.s.h; i++) {
      const j = i * 4;
      const nx = n ? n[j] * 2 - 1 : 0, ny = n ? -(n[j + 1] * 2 - 1) : 0, nz = n ? n[j + 2] * 2 - 1 : 1; // image y runs down
      const d = Math.max(0, nx * L[0] + ny * -L[1] + nz * L[2]);
      const r = ro ? ro[j] : tex.s.base.rough![0], m = me ? me[j] : tex.s.base.metal![0], o = ao ? ao[j] : 1;
      const sp = Math.pow(Math.max(0, nx * H[0] + ny * -H[1] + nz * H[2]), 2 + (1 - r) * 120) * (1 - r) * 1.5;
      for (let k = 0; k < 3; k++) { const c = Math.pow(col[j + k], 2.2), diff = c * (1 - m), spc = 0.04 * (1 - m) + c * m;
        out[j + k] = Math.pow(Math.min(1, diff * (0.15 * o + d * 0.95) + spc * sp * (0.3 + d) + spc * o * (0.22 + 0.25 * (1 - r))), 1 / 2.2); } // last term: a plain grey room reflected
      out[j + 3] = col[j + 3];
    }
    return out;
  }

  /** Copy part of the shown map into the picture shown on screen. */
  function paintImg(R: Rect | null = null) {
    if (!tex.imgData || tex.img.width !== tex.s.w || tex.img.height !== tex.s.h) { tex.img.width = tex.s.w; tex.img.height = tex.s.h; tex.imgData = tex.ig.createImageData(tex.s.w, tex.s.h); R = null; }
    const era = eraById(tex.s.era), useEra = era && tex.eraView && tex.ui.shown === 'color';
    if (useEra) R = null;
    const r2 = R ?? { x: 0, y: 0, w: tex.s.w, h: tex.s.h };
    const src = useEra ? (tex.eraCache ??= applyEra(tex.compOf('color'), tex.s.w, tex.s.h, era!).rgba) : (tex.ui.shown === 'nrm' || tex.ui.shown === 'lit') ? tex.shownData() : tex.compOf(tex.ui.shown), d = tex.imgData.data;
    const r = r2;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const i = (y * tex.s.w + x) * 4;
      d[i] = src[i] * 255 + 0.5; d[i + 1] = src[i + 1] * 255 + 0.5; d[i + 2] = src[i + 2] * 255 + 0.5; d[i + 3] = src[i + 3] * 255 + 0.5;
    }
    tex.ig.putImageData(tex.imgData, 0, 0, r.x, r.y, r.w, r.h);
  }

  tex.litTimer = 0;

  tex.relight = () => { if (tex.ui.shown !== 'nrm' && tex.ui.shown !== 'lit') return; clearTimeout(tex.litTimer); tex.litTimer = window.setTimeout(() => { tex.nrm = null; tex.lit = null; tex.paintImg(); tex.draw(); }, 140); };
}
