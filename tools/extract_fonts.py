"""Trace the D-8800 font library sheets into 1-bit glyph bitmaps.

Reads the 300 dpi scans in font_library_1.pdf (sheet RM-V-D8800-FS-80),
finds each specimen line, splits it into characters and writes src/fonts/library.json.
The app then rasterises these shapes to the machine's scan-line sizes.

Run:  python3 tools/extract_fonts.py      (needs numpy, scipy, Pillow and poppler's pdfimages)
"""
import base64, json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF = os.path.join(ROOT, 'docs', 'references', 'font_library_1.pdf')
OUT = os.path.join(ROOT, 'src', 'fonts', 'library.json')
S = 2.544  # thumbnail (1000 px wide) to scan (2544 px wide)

UC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
LC = 'abcdefghijklmnopqrstuvwxyz'
# Shared symbol run printed after most faces (same in every face, from the sheet's standard symbols)
SYM = '©#+=½¼[]*<>●°–'

def P(digits, open_='(', close=')', front=None, back=None, sym=True, weights=None, drop=''):
    """A numerals-and-punctuation specimen line: digits, opening punctuation, quote marks,
    closing punctuation, then (usually) the shared standard symbols."""
    return dict(digits=digits, front=front or open_ + '&.,:;!?', back=back or '-*$¢%/' + close, sym=sym,
                weights=weights or {}, drop=drop)


# Each face: sheet page, sizes (TV scan lines), and its specimen lines as (y centre on the
# 1000 px thumbnail, x range on the thumbnail, expected characters). In the expected string,
# '"' means "two marks that make one double quote" and '|' marks a glyph to skip.
FACES = [
    dict(id='helvetica-bold', name='Swiss Bold', similar='Helvetica Bold', page=1, sizes=[24, 28, 34, 44],
         lines=[(1088, (40, 640), UC), (1127, (40, 520), LC),
                (1163, (40, 820), P('1234567890'))]),
    dict(id='helvetica-bold-italic', name='Swiss Bold Italic', similar='Helvetica Bold Italics', page=2,
         sizes=[28, 34, 44],
         lines=[(98, (80, 700), UC), (137, (80, 580), LC), (172, (80, 900), P('1234567890'))]),
    dict(id='standard-bold', name='Standard Bold (tabular)', similar='Standard Bold', page=3, sizes=[28], tabular=True,
         lines=[(92, (40, 600), UC), (128, (40, 500), LC), (165, (40, 1000), P('1234567890', weights={'%': 3}))]),
    dict(id='spanish-helvetica', name='Swiss Bold (Spanish accents)', similar='Spanish Helvetica', page=3, sizes=[28],
         lines=[(418, (40, 660), 'ABCÇDEFGHIJKLMNÑOPQRSTUVWXYZ'), (457, (40, 600), 'aábcdeéfghiíjklmnñoópqrstuúvwxyz'),
                (493, (40, 560), P('1234567890', front='(&.,:;!¡?¿', back='-*$¢%/º)', sym=False))]),
    dict(id='eurostyle-bold-ext', name='Square Bold Extended', similar='Eurostyle Bold Extended', page=1,
         sizes=[24, 34, 44], borrow={'O': '0', 'I': 'l'},
         lines=[(430, (40, 740), 'ABCDEGHJKLMNPQRSWXYZ'), (468, (40, 860), LC + '12345'),
                (505, (40, 900), P('67890', back='$¢%)', weights={'%': 3}, drop='?*"\'-%)'))]),
    dict(id='cooper-black', name='Soft Serif Black', similar='Cooper Black', page=0, sizes=[24, 28, 34, 44],
         lines=[(910, (75, 780), UC), (948, (75, 650), LC), (985, (75, 910), P('1234567890'))]),
    dict(id='city-bold', name='Square Slab Bold', similar='City Bold', page=0, sizes=[34, 44, 64],
         lines=[(748, (75, 670), UC), (785, (75, 560), LC), (820, (75, 850), P('1234567890', '[', ']', weights={';': 2, '%': 3}))]),
    dict(id='american-typewriter', name='Typewriter Bold', similar='American Typewriter Bold', page=0,
         sizes=[28, 34, 44],
         lines=[(420, (75, 770), UC), (457, (75, 630), LC), (495, (75, 900), P('1234567890', drop="'"))]),
    dict(id='avant-garde', name='Round Geometric Medium', similar='Avant Garde Medium', page=0, sizes=[16],
         lines=[(585, (75, 600), UC), (623, (75, 530), LC), (660, (75, 820), P('1234567890'))]),
    dict(id='souvenir-demi', name='Soft Old-Style Demi', similar='Souvenir Demi', page=2, sizes=[28, 34, 44],
         lines=[(1082, (80, 740), UC), (1120, (80, 570), LC), (1157, (80, 860), P('1234567890', drop="'"))]),
    # Added 2 Dec 2026 (MolkeFKIC: more faces): the rest of the FS-80 sheet. Russian Helvetica is left out (Cyrillic),
    # and so are the CBS eye and NBC "N" logo characters (network trademarks).
    dict(id='cooper-black-italic', name='Soft Serif Black Italic', similar='Cooper Black Italics', page=0, sizes=[28, 34, 44],
         lines=[(1074, (75, 800), UC), (1111, (75, 700), LC), (1146, (75, 930), P('1234567890'))]),
    dict(id='data-70', name='Magnetic Data', similar='Data 70', page=1, sizes=[28, 34], caps_only=True,
         lines=[(120, (40, 800), UC), (157, (40, 900), P('1234567890', '[', ']'))]),
    dict(id='eight-ball', name='Fat Round Display', similar='Eight Ball', page=1, sizes=[54],
         lines=[(267, (40, 900), 'ABCDEFGHJKLMNOPQRSTUVXYZ'), (305, (40, 900), LC), (342, (40, 950), P('12345789'))]),
    dict(id='free-style', name='Handlettered Script', similar='Free Style Handletter', page=1, sizes=[34, 44],
         lines=[(595, (40, 800), UC), (632, (40, 700), LC), (668, (40, 900), P('1234567890'))]),
    dict(id='harry-obese-squeezed', name='Fat Display Condensed', similar='Harry Obese Squeezed', page=1, sizes=[36, 44], caps_only=True,
         lines=[(929, (40, 800), UC), (964, (40, 215), '1234567890')]),
    # Mandate Script is left out: its joined-up letters can't be split apart automatically.
    dict(id='oldtimer', name='Vintage Display', similar='Oldtimer', page=2, sizes=[44], caps_only=True,
         lines=[(761, (80, 800), UC), (804, (80, 900), P('1234567890'))]),
    dict(id='serif-gothic', name='Flared Gothic Extra Bold', similar='Serif Gothic Extra Bold', page=2, sizes=[30, 44, 50, 58],
         cuts={1: [222], 2: [133]},  # i/j share one group (dots overlap); 3 and 4 touch
         lines=[(924, (80, 800), UC), (965, (80, 700), LC), (999, (80, 512), P('1234567890', back='-*$¢%/#)', sym=False))]),
    dict(id='tea-chest', name='Crate Stencil', similar='Tea Chest', page=3, sizes=[44], caps_only=True, close=7,
         lines=[(254, (40, 800), UC), (291, (40, 900), P('1234567890', drop='()-*$¢%/"\''))]),  # its stencilled signs don't separate cleanly
    dict(id='harry-fat', name='Fat Display', similar='Harry Fat', page=1, sizes=[44],
         lines=[(755, (40, 500), UC), (797, (40, 420), LC), (830, (40, 740), P('1234567890'))]),
]


def load_pages():
    tmp = tempfile.mkdtemp()
    subprocess.run(['pdfimages', '-j', PDF, os.path.join(tmp, 'p')], check=True)
    pages = []
    for i in range(4):
        im = Image.open(os.path.join(tmp, f'p-{i:03d}.jpg')).convert('L')
        pages.append(np.array(im))
    return pages


def line_ink(page, x0, x1, yc, half=46):
    """Label ink around one specimen line; keep only components centred within +-half rows of yc."""
    y0, y1 = max(0, yc - 110), min(page.shape[0], yc + 110)
    ink = page[y0:y1, x0:x1] < 128
    lab, n = ndimage.label(ink, structure=np.ones((3, 3)))
    keep = np.zeros(n + 1, bool)
    for i, sl in enumerate(ndimage.find_objects(lab)):
        cy = (sl[0].start + sl[0].stop) / 2 + y0
        if abs(cy - yc) <= half:
            keep[i + 1] = True
    return keep[lab], y0


def groups_for(ink, close=0):
    if close:  # stencil faces: join a letter's separate pieces across the stencil gaps, then keep only real ink
        lab, n = ndimage.label(ndimage.binary_dilation(ink, structure=np.ones((1, close))), structure=np.ones((3, 3)))
        lab = lab * ink
    else:
        lab, n = ndimage.label(ink, structure=np.ones((3, 3)))
    objs = ndimage.find_objects(lab)
    comps = []
    for i, sl in enumerate(objs):
        area = int((lab[sl] == i + 1).sum())
        if area < 12:  # dust
            continue
        comps.append(dict(i=i + 1, y0=sl[0].start, y1=sl[0].stop, x0=sl[1].start, x1=sl[1].stop, area=area))
    comps.sort(key=lambda c: c['x0'])
    groups = []
    for c in comps:
        merged = False
        for g in groups[-3:]:
            ov = min(g['x1'], c['x1']) - max(g['x0'], c['x0'])
            narrow = min(g['x1'] - g['x0'], c['x1'] - c['x0'])
            if ov > 0.45 * narrow:
                g['ids'].append(c['i']); g['x0'] = min(g['x0'], c['x0']); g['x1'] = max(g['x1'], c['x1'])
                g['y0'] = min(g['y0'], c['y0']); g['y1'] = max(g['y1'], c['y1']); merged = True; break
        if not merged:
            groups.append(dict(ids=[c['i']], x0=c['x0'], x1=c['x1'], y0=c['y0'], y1=c['y1']))
    return lab, groups


def pack(bits):
    return base64.b64encode(np.packbits(bits.astype(np.uint8), axis=1).tobytes()).decode()


def split_widest(lab, groups, k):
    """Touching letters (e.g. American Typewriter W-X) come out as one group: cut the k widest
    groups at their thinnest column near the middle."""
    for _ in range(k):
        j = max(range(len(groups)), key=lambda n: groups[n]['x1'] - groups[n]['x0'])
        g = groups[j]
        cols = np.isin(lab[:, g['x0']:g['x1']], g['ids']).sum(0)
        w = g['x1'] - g['x0']
        lo, hi = int(w * 0.3), int(w * 0.7)
        cut = g['x0'] + lo + int(np.argmin(cols[lo:hi]))
        a = dict(g, x1=cut, ids=list(g['ids']), cut=('lt', cut))
        b = dict(g, x0=cut, ids=list(g['ids']), cut=('ge', cut))
        groups[j:j + 1] = [a, b]
    return groups


def group_bits(lab, parts):
    gx0 = min(p['x0'] for p in parts); gx1 = max(p['x1'] for p in parts)
    gy0 = min(p['y0'] for p in parts); gy1 = max(p['y1'] for p in parts)
    bits = np.zeros((gy1 - gy0, gx1 - gx0), bool)
    for p in parts:
        sub = np.isin(lab[gy0:gy1, p['x0']:p['x1']], p['ids'])
        bits[:, p['x0'] - gx0:p['x1'] - gx0] |= sub
    # trim empty rows/cols (a cut can leave them)
    rows, cols = np.where(bits.any(1))[0], np.where(bits.any(0))[0]
    bits = bits[rows[0]:rows[-1] + 1, cols[0]:cols[-1] + 1]
    return bits, gx0 + cols[0], gy0 + rows[0]


def norm(bits, n=24):
    return np.array(Image.fromarray(bits.astype(np.uint8) * 255).resize((n, n))) > 127


def assign_punct(lab, groups, spec, copyright_ref):
    """Map groups on a numerals line to characters. Returns list of (char, [groups])."""
    out = []
    d = len(spec['digits'])
    for n, c in enumerate(spec['digits']):
        out.append((c, [groups[n]]))
    wt = spec['weights']
    pos = d
    for c in spec['front']:
        k = wt.get(c, 1); out.append((c, groups[pos:pos + k])); pos += k
    start = pos
    if spec['sym']:
        # find the (C) symbol by shape, it starts the shared symbol run
        best, end = -1, None
        for n in range(start, len(groups)):
            b, _, _ = group_bits(lab, [groups[n]])
            score = (norm(b) == copyright_ref).mean()
            if score > best: best, end = score, n
    else:
        end = len(groups)
    back = spec['back']
    bstart = end - sum(wt.get(c, 1) for c in back)
    pos = bstart
    for c in back:
        k = wt.get(c, 1); out.append((c, groups[pos:pos + k])); pos += k
    mid = groups[start:bstart]
    if len(mid) % 2 == 1:
        out.append(("'", [mid[0]])); mid = mid[1:]
    if len(mid) >= 2:
        out.append(('"', mid[:2]))
    return [(c, gs) for c, gs in out if c not in spec['drop']]


def main():
    pages = load_pages()
    out = dict(source='RM-V-D8800-FS-80 font library sheet, 300 dpi scan (not in the public repo)',
               note='Traced from printed specimens; the sheet labels each face "Similar to". Units are scan pixels.',
               faces=[])
    problems = 0
    copyright_ref = None
    symbols = None
    for f in FACES:
        page = pages[f['page']]
        glyphs = {}
        cap_tops = []
        gaps = []
        for li, (yc, (xa, xb), chars) in enumerate(f['lines']):
            x0, x1 = int(xa * S), int(xb * S)
            ink, _ = line_ink(page, x0, x1, int(yc * S))
            lab, groups = groups_for(ink, f.get('close', 0))
            for xc in f.get('cuts', {}).get(li, []):  # hand-placed cuts (thumbnail x) for letters printed touching
                cx = int(xc * S) - x0
                j = next(n for n, g in enumerate(groups) if g['x0'] < cx < g['x1'])
                g = groups[j]
                groups[j:j + 1] = [dict(g, x1=cx, ids=list(g['ids']), cut=('lt', cx)), dict(g, x0=cx, ids=list(g['ids']), cut=('ge', cx))]
            if isinstance(chars, str):
                if len(groups) < len(chars):
                    groups = split_widest(lab, groups, len(chars) - len(groups))
                if len(groups) != len(chars):
                    print(f"!! {f['id']} line {li}: {len(groups)} groups for {len(chars)} chars", file=sys.stderr)
                    problems += 1; continue
                pairs = [(c, [g]) for c, g in zip(chars, groups)]
                gaps += [b['x0'] - a['x1'] for a, b in zip(groups, groups[1:]) if 'cut' not in a and 'cut' not in b]
            else:
                if copyright_ref is None:  # first face (Helvetica Bold) defines the shared symbols
                    n0 = len(chars['digits']) + len(chars['front'])
                    # shared run is the last 18 groups: (C) # + = 1/2(3) 1/4(3) [ ] * < > dot deg dash
                    sym = groups[-18:]
                    b, _, _ = group_bits(lab, [sym[0]])
                    copyright_ref = norm(b)
                    seq = [('©', [sym[0]]), ('#', [sym[1]]), ('+', [sym[2]]), ('=', [sym[3]]), ('½', sym[4:7]),
                           ('¼', sym[7:10]), ('[', [sym[10]]), (']', [sym[11]]), ('*', [sym[12]]), ('<', [sym[13]]),
                           ('>', [sym[14]]), ('•', [sym[15]]), ('°', [sym[16]]), ('–', [sym[17]])]
                    symbols = (lab, [x for x in seq if x[1]])
                pairs = assign_punct(lab, groups, chars, copyright_ref)
                if chars['sym']:
                    pairs += symbols[1] if symbols[0] is lab else []
            # baseline = median bottom of glyphs that sit on it
            bottoms = np.array([max(g['y1'] for g in gs) for c, gs in pairs if c.isalnum() and c not in 'gjpqyQJ,'])
            vals, cnt = np.unique(bottoms, return_counts=True)
            mode = vals[np.argmax(cnt)]
            base = int(np.median(bottoms[np.abs(bottoms - mode) <= 3]))
            for c, gs in pairs:
                bits, gx, gy = group_bits(lab, gs)
                glyphs[c] = dict(w=int(bits.shape[1]), h=int(bits.shape[0]), top=int(gy - base), bits=pack(bits))
                if li == 0 and c in 'EFHIKLMNTXZ':
                    cap_tops.append(base - gy)
        if not cap_tops:
            print(f"!! {f['id']}: no cap height", file=sys.stderr); problems += 1; continue
        cap = int(np.median(cap_tops))
        xh = next((-glyphs[c]['top'] for c in 'xzvw' if c in glyphs), None)
        desc = max([g['h'] + g['top'] for k, g in glyphs.items() if k in 'gjpqy'] or [0])
        # each face's own '*' on the sheet is a small raised mark; the brochure photos show the large
        # standard-symbol asterisk in use, so faces take that one
        glyphs.pop('*', None) if f['id'] != 'helvetica-bold' else None
        # Eurostyle's specimen leaves out some capitals; the sheet's own 0 and l stand in for O and I
        for c, sub in f.get('borrow', {}).items():
            if c not in glyphs and sub in glyphs:
                glyphs[c] = dict(glyphs[sub], borrowed=sub)
        out['faces'].append(dict(id=f['id'], name=f['name'], similar=f['similar'], sizes=f['sizes'], capPx=cap,
                                 gapPx=int(np.median([g for g in gaps if g > 0])),
                                 xHeightPx=xh, descPx=int(desc), tabular=f.get('tabular', False), glyphs=glyphs))
        print(f"{f['id']}: {len(glyphs)} glyphs, cap {cap}px, x {xh}px, desc {desc}px")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as fh:
        json.dump(out, fh, separators=(',', ':'), ensure_ascii=False)
    print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB;', problems, 'problem lines')


if __name__ == '__main__':
    main()
