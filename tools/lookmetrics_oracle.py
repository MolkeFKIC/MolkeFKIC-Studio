"""Independent check of src/chain/lookmetrics.ts (TV Chain M5).

Computes the shared look measurements (docs/contracts/measurement-checks.md, section 1) straight from that document and
Unity's LookLabMeasureWindow.cs, in numpy float32, and writes each picture's 8-bit RGBA so the TypeScript tool can
measure the very same pixels:

    python3 tools/lookmetrics_oracle.py OUT_DIR picture1.jpg picture2.png ...
    npm run test:measure -- OUT_DIR

OUT_DIR gets oracle.json (the numbers) and one .rgba file per picture (width, height as two little-endian uint32, then
RGBA bytes, top row first).
"""
import json, math, os, struct, sys
import numpy as np
from PIL import Image

f32 = np.float32


def round_even(x):
    return np.rint(x).astype(np.int64)  # numpy rounds halves to even, like Unity's Mathf.RoundToInt


def percentile(hist, n, q):
    target = math.ceil(float(f32(f32(q) * f32(n))))
    acc = np.cumsum(hist)
    idx = np.nonzero(acc >= target)[0]
    return int(idx[0]) if len(idx) else len(hist) - 1


def lab(rgb):
    c = (np.arange(256, dtype=f32) / f32(255)).astype(f32)
    lin = np.where(c <= f32(0.04045), c / f32(12.92), np.power((c + f32(0.055)) / f32(1.055), f32(2.4))).astype(f32)
    r, g, b = (lin[rgb[..., k]] for k in range(3))
    x = (f32(0.4124) * r + f32(0.3576) * g + f32(0.1805) * b) / f32(0.95047)
    y = f32(0.2126) * r + f32(0.7152) * g + f32(0.0722) * b
    z = (f32(0.0193) * r + f32(0.1192) * g + f32(0.9505) * b) / f32(1.08883)
    F = lambda t: np.where(t > f32(0.008856), np.cbrt(t.astype(np.float64)).astype(f32), f32(7.787) * t + f32(16 / 116)).astype(f32)
    fx, fy, fz = F(x), F(y), F(z)
    return (f32(116) * fy - f32(16)).astype(f32), (f32(500) * (fx - fy)).astype(f32), (f32(200) * (fy - fz)).astype(f32)


def area_resize_1d(a, n_out, axis):
    n = a.shape[axis]
    scale = n / n_out
    out = []
    for j in range(n_out):
        x0, x1 = j * scale, (j + 1) * scale
        acc = 0.0
        for i in range(int(math.floor(x0)), min(int(math.ceil(x1)), n)):
            w = min(i + 1, x1) - max(i, x0)
            if w > 0:
                acc = acc + w * np.take(a, i, axis=axis).astype(np.float64)
        out.append((acc / (x1 - x0)).astype(f32))
    return np.stack(out, axis=axis)


def sharpness576(luma):
    h, w = luma.shape
    nh = min(576, h)
    nw = max(1, int(round_even(f32(f32(w * nh) / f32(h)))))
    img = luma if (nh == h and nw == w) else area_resize_1d(area_resize_1d(luma, nw, 1), nh, 0)
    d = img.astype(np.float64)
    std = math.sqrt(max(0.0, (d * d).mean() - d.mean() ** 2))
    c = img[1:-1, 1:-1]
    lap = np.abs(f32(4) * c - img[1:-1, :-2] - img[1:-1, 2:] - img[:-2, 1:-1] - img[2:, 1:-1]).astype(np.float64)
    return float(f32(lap.mean() / std)) if std > 1e-6 and lap.size else 0.0


def measure(rgb):
    h, w, _ = rgb.shape
    n = w * h
    yv = (f32(0.299) * rgb[..., 0].astype(f32) + f32(0.587) * rgb[..., 1].astype(f32) + f32(0.114) * rgb[..., 2].astype(f32)).astype(f32)
    yhist = np.bincount(np.clip(round_even(yv), 0, 255).ravel(), minlength=256)
    L, A, B = lab(rgb)
    lhist = np.bincount(np.clip(round_even((L * f32(10)).astype(f32)), 0, 1000).ravel(), minlength=1001)
    C = np.sqrt((A * A + B * B).astype(f32)).astype(f32)
    mean = lambda v, m: float(f32(v[m].astype(np.float64).sum() / m.sum())) if m.sum() else None
    neutral = C < 10
    sh, mi = neutral & (L >= 5) & (L <= 25), neutral & (L >= 35) & (L <= 60)
    hi = neutral & (L >= 70) & (L <= 90)
    return {
        'pctBelow16': float(f32(f32(100 * int((yv <= 16).sum())) / f32(n))),
        'yP05': percentile(yhist, n, 0.05), 'yP10': percentile(yhist, n, 0.10), 'yP25': percentile(yhist, n, 0.25),
        'yP50': percentile(yhist, n, 0.50), 'yP95': percentile(yhist, n, 0.95),
        'labBlackL': float(f32(percentile(lhist, n, 0.01) / 10)), 'labMedianL': float(f32(percentile(lhist, n, 0.5) / 10)),
        'labWhiteL': float(f32(percentile(lhist, n, 0.99) / 10)),
        'chromaDark': mean(C, L < 30), 'chromaMid': mean(C, (L >= 30) & (L <= 70)), 'chromaBright': mean(C, L > 70),
        'castShadowA': mean(A, sh), 'castShadowB': mean(B, sh), 'castMidA': mean(A, mi), 'castMidB': mean(B, mi),
        'castHighA': mean(A, hi), 'castHighB': mean(B, hi),
        'sharpness576': sharpness576((yv / f32(255)).astype(f32)),
    }


if __name__ == '__main__':
    out, files = sys.argv[1], sys.argv[2:]
    os.makedirs(out, exist_ok=True)
    res = {}
    for i, path in enumerate(files):
        rgba = np.asarray(Image.open(path).convert('RGBA'))
        name = f'{i:02d}_{os.path.splitext(os.path.basename(path))[0][:24]}'
        with open(os.path.join(out, name + '.rgba'), 'wb') as fh:
            fh.write(struct.pack('<II', rgba.shape[1], rgba.shape[0]) + rgba.tobytes())
        res[name] = measure(rgba[..., :3])
    json.dump(res, open(os.path.join(out, 'oracle.json'), 'w'), indent=1)
    print(f'measured {len(res)} pictures -> {out}')
