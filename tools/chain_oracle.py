"""TV Chain test oracle (M1): an independent check of the TypeScript PAL encoder, written separately in Python
straight from the BT.470 equations, so a mistake in the engine can't hide behind the same mistake in its test.

Run:  npm run test:chain -- --json bars.json
      python tools/chain_oracle.py bars.json

It rebuilds the 100 % colour-bar line the engine encoded (row 101 = field 2, line 386) sample by sample from
  S(t) = Y' + U sin(wt) + s V cos(wt),  U = 0.493 (B'-Y'),  V = 0.877 (R'-Y'),  w = 2 pi fsc,
  fsc = 283.75 fH + 25 Hz,  s = V-switch (+1/-1 on alternate lines),  t from line 1 of the frame,
and compares it with the engine's samples in the middle of each bar (where the band-limiting filters have
settled), then measures the line sync width and the burst amplitude and phase on the engine's samples.
Needs only the Python standard library.
"""
import json, math, sys

FSC = 283.75 * 15625 + 25          # Hz (BT.470 System I)
FS = 4 * FSC                       # sampling at 4 x subcarrier
T0 = -1.5e-6                       # first stored sample: start of the front porch, 1.5 us before 0H
TA = 132 / 13.5e6                  # first Rec. 601 sample after 0H (BT.601: 864 - 720 - 12)
PIC0, PICW = 9, 702                # picture samples on the 720 grid
BARS = [(1, 1, 1), (1, 1, 0), (0, 1, 1), (0, 1, 0), (1, 0, 1), (1, 0, 0), (0, 0, 1), (0, 0, 0)]
NAMES = ['white', 'yellow', 'cyan', 'green', 'magenta', 'red', 'blue', 'black']

def main(path):
    d = json.load(open(path))
    row = d['composite100']['row']
    x = d['composite100']['samples']
    line = 23 + row // 2 if row % 2 == 0 else 336 + (row - 1) // 2
    absl = line - 1
    s = 1 if absl % 2 == 0 else -1
    phase = lambda i: 2 * math.pi * FSC * (absl * 64e-6 + T0 + i / FS)
    worst, fails = 0.0, 0
    print(f'Row {row} = line {line}, V-switch {"+" if s > 0 else "-"}')
    for k, (r, g, b) in enumerate(BARS):
        y = 0.299 * r + 0.587 * g + 0.114 * b
        u, v = 0.493 * (b - y), 0.877 * (r - y)
        centre = TA + (PIC0 + (k + 0.5) * PICW / 8) / 13.5e6
        ic = round((centre - T0) * FS)
        err = max(abs(x[i] - (y + u * math.sin(phase(i)) + s * v * math.cos(phase(i)))) for i in range(ic - 20, ic + 20))
        worst = max(worst, err)
        ok = err < 0.005
        fails += not ok
        print(f'  {"PASS" if ok else "FAIL"} {NAMES[k]:8s} max difference from BT.470 equations: {err:.6f} (limit 0.005)')
    # sync width at half amplitude
    half = -0.3 / 0.7 / 2
    cross = [i + (x[i] - half) / (x[i] - x[i + 1]) for i in range(0, 200) if (x[i] - half) * (x[i + 1] - half) < 0]
    width = (cross[1] - cross[0]) / FS * 1e6
    ok = abs(width - 4.7) <= 0.2; fails += not ok
    print(f'  {"PASS" if ok else "FAIL"} line sync width {width:.4f} us (4.7 +/- 0.2)')
    # burst amplitude and phase, middle 4 us of a 10-cycle burst starting 5.6 us after 0H
    i0 = round((5.6e-6 + 0.6e-6 - T0) * FS); n = 16
    su = sum(x[i] * math.sin(phase(i)) for i in range(i0, i0 + n)) * 2 / n
    sv = sum(x[i] * math.cos(phase(i)) for i in range(i0, i0 + n)) * 2 / n
    amp, ph = 2 * math.hypot(su, sv), math.degrees(math.atan2(sv, su)) % 360
    want = 135 if s > 0 else 225
    ok = abs(amp - 3 / 7) <= 3 / 7 * 0.03 and abs(ph - want) < 1; fails += not ok
    print(f'  {"PASS" if ok else "FAIL"} burst {amp:.4f} p-p (3/7 = {3/7:.4f} +/- 3 %), phase {ph:.2f} deg (want {want})')
    # the engine's own checks, re-reported
    eng = d['checks']
    print(f'Engine checks: {sum(c["pass"] for c in eng)} of {len(eng)} pass')
    print('ORACLE AGREES' if fails == 0 else f'ORACLE DISAGREES ({fails} failures)')
    return 1 if fails else 0

if __name__ == '__main__':
    sys.exit(main(sys.argv[1]))
