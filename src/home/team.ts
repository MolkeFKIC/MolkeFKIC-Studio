// HOME COMPUTER tab: team colours. Period strategy games drew each unit once and swapped a run of palette registers
// for each player's side. Here a run of registers (the "team" colours) is re-tinted to each side's hue, keeping every
// colour's lightness, then snapped to the nearest colour the machine can make. Palette machines only.
import { Mode } from './machines';
import { Project } from './picture';

export const SIDES: { name: string; hue: number | null }[] = [
  { name: 'As drawn', hue: null }, { name: 'Red', hue: 0 }, { name: 'Blue', hue: 220 }, { name: 'Green', hue: 120 },
  { name: 'Yellow', hue: 55 }, { name: 'Purple', hue: 285 }, { name: 'Orange', hue: 28 }, { name: 'Cyan', hue: 185 },
];
export const teamOk = (mo: Mode) => mo.kind === 'registers' || mo.kind === 'ehb';

function hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function rgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
/** The registers for one side (only the team run changes). */
export function teamRegs(p: Project, mo: Mode, hue: number | null): number[] {
  const regs = p.regs.slice();
  if (hue === null || !p.team || !teamOk(mo)) return regs;
  for (let k = p.team.lo; k <= p.team.hi && k < regs.length; k++) {
    const [, s, l] = hsl(...mo.m.rgb(regs[k]));
    const [r, g, b] = rgb(hue, Math.max(0.55, s), l);
    regs[k] = mo.m.nearest(r, g, b);
  }
  return regs;
}
/** A copy of the project dressed in one side's colours (frames shared, not copied: read only). */
export const teamProject = (p: Project, mo: Mode, side: { name: string; hue: number | null }): Project => ({ ...p, name: side.hue === null ? p.name : `${p.name} ${side.name}`, regs: teamRegs(p, mo, side.hue) });
