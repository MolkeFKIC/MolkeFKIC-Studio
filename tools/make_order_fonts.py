"""Build the "made to order" caption faces: period broadcast typefaces the font sheet doesn't list.

The D-8800 font sheet says "custom alphabets and logo fonts can be prepared to your specifications", so a station
could have any face made. The real faces (Futura, Franklin Gothic, Times...) are commercial, so these are drawn
from free look-alikes under open licences (tools/font-sources/ and public/paint-fonts/, licences beside them),
rendered big and stored as 1-bit bitmaps in the same form as the traced sheet faces (src/fonts/library.json):
capitals about 60 pixels tall, so the app scales them the same way.

Run:  python3 tools/make_order_fonts.py      (needs Pillow and numpy)
Writes src/fonts/made-to-order.json.
"""
import base64, json, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src', 'fonts', 'made-to-order.json')
PF = os.path.join(ROOT, 'public', 'paint-fonts')
TS = os.path.join(ROOT, 'tools', 'font-sources')
CAP = 60  # target capital height in pixels, about the same as the traced sheet (55-64)

CHARS = ('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
         '&.,:;!?\'"-*$¢%/()[]©#+=½¼<>•°–@')

# id, name, the period face it stands in for, file, why it is here
FACES = [
    ('futura-bold', 'Geometric Bold', 'Futura Bold (look-alike: Jost Bold)', os.path.join(PF, 'jost-latin-700-normal.woff2'),
     'Geometric sans used on titles and captions on both sides of the Atlantic.'),
    ('franklin-gothic', 'Gothic Heavy', 'Franklin Gothic Heavy (look-alike: Libre Franklin Bold)',
     os.path.join(TS, 'libre-franklin-latin-700-normal.woff2'), 'American news and sports workhorse.'),
    ('helvetica-condensed', 'Swiss Bold Condensed', 'Helvetica Bold Condensed (look-alike: Archivo Narrow Bold)',
     os.path.join(TS, 'archivo-narrow-latin-700-normal.woff2'), 'Condensed sans for long names on straps and results tables.'),
    ('univers-bold', 'Neo-Grotesk Bold', 'Univers 65 (nearest free face: Liberation Sans Bold, which is closer to Arial)', os.path.join(PF, 'LiberationSans-Bold.ttf'),
     'European grotesque, the standard on many British and Irish caption machines.'),
    ('times-bold', 'Roman Bold', 'Times Bold (look-alike: Tinos Bold)', os.path.join(PF, 'tinos-latin-700-normal.woff2'),
     'Serif for drama titles, credits and current affairs.'),
    ('times-roman', 'Roman', 'Times Roman (look-alike: Tinos)', os.path.join(PF, 'tinos-latin-400-normal.woff2'),
     'Lighter serif for credits and quotations.'),
    ('rockwell-bold', 'Slab Bold', 'Rockwell Bold (look-alike: Arvo Bold)', os.path.join(PF, 'arvo-latin-700-normal.woff2'),
     'Slab serif for game shows, sport and children\'s programmes.'),
]


def pack(bits):
    return base64.b64encode(np.packbits(bits.astype(np.uint8), axis=1).tobytes()).decode()


def render(font, ch):
    """Draw one character with its baseline at y = 300; return (bits, left, top-relative-to-baseline)."""
    im = Image.new('L', (600, 450), 0)
    ImageDraw.Draw(im).text((100, 300), ch, font=font, fill=255, anchor='ls')
    a = np.array(im) >= 128
    rows, cols = np.where(a.any(1))[0], np.where(a.any(0))[0]
    if not len(rows):
        return None
    return a[rows[0]:rows[-1] + 1, cols[0]:cols[-1] + 1], int(rows[0] - 300)


def main():
    out = dict(source='Made-to-order faces drawn from free look-alike fonts by tools/make_order_fonts.py',
               note='Not on the font sheet: the sheet says custom alphabets could be prepared. Units are pixels.', faces=[])
    for fid, name, similar, path, why in FACES:
        # find the point size that makes the capitals CAP pixels tall
        probe = ImageFont.truetype(path, 100)
        hb = render(probe, 'H')[0]
        font = ImageFont.truetype(path, round(100 * CAP / hb.shape[0]))
        glyphs = {}
        for ch in CHARS:
            r = render(font, ch)
            if r is None or (ch not in '•' and font.getmask(ch).getbbox() is None):
                continue
            bits, top = r
            glyphs[ch] = dict(w=int(bits.shape[1]), h=int(bits.shape[0]), top=top, bits=pack(bits))
        cap = -glyphs['H']['top']
        xh = -glyphs['x']['top']
        desc = max(g['h'] + g['top'] for k, g in glyphs.items() if k in 'gjpqy')
        # spacing: the font's own gap between H and H, ink to ink
        hh = render(font, 'HH')[0]
        gap = int(hh.shape[1] - 2 * glyphs['H']['w'])
        out['faces'].append(dict(id=fid, name=name, similar=similar, sizes=[], madeToOrder=True, why=why, capPx=cap,
                                 gapPx=max(3, gap), xHeightPx=xh, descPx=desc, tabular=False, glyphs=glyphs))
        print(f'{fid}: {len(glyphs)} glyphs, cap {cap}, x {xh}, desc {desc}, gap {gap}')
    with open(OUT, 'w') as fh:
        json.dump(out, fh, separators=(',', ':'), ensure_ascii=False)
    print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')


if __name__ == '__main__':
    main()
