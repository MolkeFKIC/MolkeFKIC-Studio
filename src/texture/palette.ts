// TEXTURE tab: era palette packs. Each pack is a block of swatches like the PAINT tab's palettes. A pack only offers
// colours to pick: brushes stay unrestricted. Sources are in docs/texture/texture-painted.md.
import { fixedPalette } from './era';

export interface PalettePack { id: string; name: string; note: string; colours: number[][] }

const h = (s: string): number[] => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);

/** IBM CGA 16 colours: the RGBI wiring. Colour 6 is dark yellow with its green halved: brown. */
function cga(): number[][] {
  return Array.from({ length: 16 }, (_, i) => {
    const lift = (i >> 3) * 0x55, r = ((i >> 2) & 1) * 0xAA + lift, g = ((i >> 1) & 1) * 0xAA + lift, b = (i & 1) * 0xAA + lift;
    return [r, i === 6 ? 0x55 : g, b].map((v) => v / 255);
  });
}
/** IBM EGA: 2 bits per channel (0, 55, AA, FF), 64 colours. */
function ega(): number[][] {
  const lv = (hi: number, lo: number) => (hi * 0xAA + lo * 0x55) / 255;
  return Array.from({ length: 64 }, (_, i) => [lv((i >> 5) & 1, (i >> 2) & 1), lv((i >> 4) & 1, (i >> 1) & 1), lv((i >> 3) & 1, i & 1)]);
}

export const PACKS: PalettePack[] = [
  { id: 'cga', name: 'CGA 16', note: 'IBM CGA, 16 colours from the RGBI wiring.', colours: cga() },
  { id: 'ega', name: 'EGA 64', note: 'IBM EGA, 2 bits per channel, 64 colours.', colours: ega() },
  { id: 'c64', name: '8-bit Sprite Computer 16', note: 'The 16 colours of the 8-bit sprite computer, as Pepto measured them. A stand-in: the chip made them as a video signal.',
    colours: ['#000000', '#FFFFFF', '#68372B', '#70A4B2', '#6F3D86', '#588D43', '#352879', '#B8C76F', '#6F4F25', '#433900', '#9A6759', '#444444', '#6C6C6C', '#9AD284', '#6C5EB5', '#959595'].map(h) },
  { id: 'gb', name: 'Green Handheld LCD', note: 'The four greens of the first handheld console screens, as the common emulator values. A stand-in.', colours: ['#0F380F', '#306230', '#8BAC0F', '#9BBC0F'].map(h) },
  { id: 'quake', name: '90s 3D Shooter A 256', note: 'The stand-in 3D shooter A palette used by the Era box: 16 ramps of 16.', colours: fixedPalette('quake') },
  { id: 'doom', name: '90s 3D Shooter B 256', note: 'The stand-in 3D shooter B palette used by the Era box: 16 ramps of 16.', colours: fixedPalette('doom') },
];
export const packById = (id: string) => PACKS.find((p) => p.id === id) ?? PACKS[0];
