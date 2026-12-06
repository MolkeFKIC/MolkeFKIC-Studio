;; MolkeFKIC Studio: the TV Chain's two busiest filters (convolve, resamplePlane in ../dsp.ts) as WebAssembly SIMD.
;; Speed only (4 Dec 2026). Every output is the same sum, in the same order, in double precision, rounded to single
;; precision once on store, exactly like the JavaScript; two outputs travel side by side in one 128-bit register
;; (f64x2), which changes nothing about either sum. No fused multiply-add exists here, so no rounding is skipped.
;; Rebuild: node tools/build-wasm.mjs (writes dsp-wasm.ts).
(module
  (memory (export "mem") 1)

  ;; widen(from32, to64, n): single to double precision (exact)
  (func (export "widen") (param $f i32) (param $t i32) (param $n i32)
    (block $d (loop $l (br_if $d (i32.le_s (local.get $n) (i32.const 0)))
      (f64.store (local.get $t) (f64.promote_f32 (f32.load (local.get $f))))
      (local.set $f (i32.add (local.get $f) (i32.const 4))) (local.set $t (i32.add (local.get $t) (i32.const 8)))
      (local.set $n (i32.sub (local.get $n) (i32.const 1))) (br $l))))

  ;; conv(src64, h64, m, out32, b0, count): out[j] = sum over k = 0..m-1 of h[k] * src[b0 + j + k]
  (func (export "conv") (param $src i32) (param $h i32) (param $m i32) (param $out i32) (param $b0 i32) (param $count i32)
    (local $j i32) (local $p i32) (local $hp i32) (local $he i32) (local $hk v128) (local $s f64) (local $a0 v128) (local $a1 v128) (local $a2 v128) (local $a3 v128) (local $a4 v128) (local $a5 v128) (local $a6 v128) (local $a7 v128)
    (local.set $he (i32.add (local.get $h) (i32.shl (local.get $m) (i32.const 3))))
    (block $dN (loop $lN
      (br_if $dN (i32.gt_s (i32.add (local.get $j) (i32.const 16)) (local.get $count)))
      (local.set $a0 (f64x2.splat (f64.const 0)))
      (local.set $a1 (f64x2.splat (f64.const 0)))
      (local.set $a2 (f64x2.splat (f64.const 0)))
      (local.set $a3 (f64x2.splat (f64.const 0)))
      (local.set $a4 (f64x2.splat (f64.const 0)))
      (local.set $a5 (f64x2.splat (f64.const 0)))
      (local.set $a6 (f64x2.splat (f64.const 0)))
      (local.set $a7 (f64x2.splat (f64.const 0)))
      (local.set $p (i32.add (local.get $src) (i32.shl (i32.add (local.get $b0) (local.get $j)) (i32.const 3))))
      (local.set $hp (local.get $h))
      (block $dk (loop $lk
        (br_if $dk (i32.ge_u (local.get $hp) (local.get $he)))
        (local.set $hk (v128.load64_splat (local.get $hp)))
        (local.set $a0 (f64x2.add (local.get $a0) (f64x2.mul (local.get $hk) (v128.load offset=0 (local.get $p)))))
        (local.set $a1 (f64x2.add (local.get $a1) (f64x2.mul (local.get $hk) (v128.load offset=16 (local.get $p)))))
        (local.set $a2 (f64x2.add (local.get $a2) (f64x2.mul (local.get $hk) (v128.load offset=32 (local.get $p)))))
        (local.set $a3 (f64x2.add (local.get $a3) (f64x2.mul (local.get $hk) (v128.load offset=48 (local.get $p)))))
        (local.set $a4 (f64x2.add (local.get $a4) (f64x2.mul (local.get $hk) (v128.load offset=64 (local.get $p)))))
        (local.set $a5 (f64x2.add (local.get $a5) (f64x2.mul (local.get $hk) (v128.load offset=80 (local.get $p)))))
        (local.set $a6 (f64x2.add (local.get $a6) (f64x2.mul (local.get $hk) (v128.load offset=96 (local.get $p)))))
        (local.set $a7 (f64x2.add (local.get $a7) (f64x2.mul (local.get $hk) (v128.load offset=112 (local.get $p)))))
        (local.set $p (i32.add (local.get $p) (i32.const 8)))
        (local.set $hp (i32.add (local.get $hp) (i32.const 8)))
        (br $lk)))
      (local.set $p (i32.add (local.get $out) (i32.shl (local.get $j) (i32.const 2))))
      (v128.store64_lane offset=0 0 (local.get $p) (f32x4.demote_f64x2_zero (local.get $a0)))
      (v128.store64_lane offset=8 0 (local.get $p) (f32x4.demote_f64x2_zero (local.get $a1)))
      (v128.store64_lane offset=16 0 (local.get $p) (f32x4.demote_f64x2_zero (local.get $a2)))
      (v128.store64_lane offset=24 0 (local.get $p) (f32x4.demote_f64x2_zero (local.get $a3)))
      (v128.store64_lane offset=32 0 (local.get $p) (f32x4.demote_f64x2_zero (local.get $a4)))
      (v128.store64_lane offset=40 0 (local.get $p) (f32x4.demote_f64x2_zero (local.get $a5)))
      (v128.store64_lane offset=48 0 (local.get $p) (f32x4.demote_f64x2_zero (local.get $a6)))
      (v128.store64_lane offset=56 0 (local.get $p) (f32x4.demote_f64x2_zero (local.get $a7)))
      (local.set $j (i32.add (local.get $j) (i32.const 16)))
      (br $lN)))
    (block $d1 (loop $l1
      (br_if $d1 (i32.ge_s (local.get $j) (local.get $count)))
      (local.set $s (f64.const 0))
      (local.set $p (i32.add (local.get $src) (i32.shl (i32.add (local.get $b0) (local.get $j)) (i32.const 3))))
      (local.set $hp (local.get $h))
      (block $dk1 (loop $lk1
        (br_if $dk1 (i32.ge_u (local.get $hp) (local.get $he)))
        (local.set $s (f64.add (local.get $s) (f64.mul (f64.load (local.get $hp)) (f64.load (local.get $p)))))
        (local.set $p (i32.add (local.get $p) (i32.const 8)))
        (local.set $hp (i32.add (local.get $hp) (i32.const 8)))
        (br $lk1)))
      (f32.store (i32.add (local.get $out) (i32.shl (local.get $j) (i32.const 2))) (f32.demote_f64 (local.get $s)))
      (local.set $j (i32.add (local.get $j) (i32.const 1)))
      (br $l1))))

  ;; hplane(src32, w, h, ow, taps, idx32, w64, tmp32, pair64): the horizontal pass of resamplePlane. Two picture
  ;; lines at a time: line y and y + 1 are laid side by side in double precision (pair64), so one register holds the
  ;; same output sample of both lines; each line's sum still runs over k = 0..taps-1 in order.
  (func (export "hplane") (param $src i32) (param $w i32) (param $h i32) (param $ow i32) (param $t i32)
    (param $idx i32) (param $wt i32) (param $tmp i32) (param $pair i32)
    (local $y i32) (local $y1 i32) (local $x i32) (local $pa i32) (local $pb i32) (local $q i32)
    (local $i i32) (local $k i32) (local $ip i32) (local $wp i32) (local $acc v128) (local $tb i32) (local $o0 i32) (local $o1 i32)
    (block $dy (loop $ly
      (br_if $dy (i32.ge_s (local.get $y) (local.get $h)))
      (local.set $y1 (select (i32.add (local.get $y) (i32.const 1)) (local.get $y) (i32.lt_s (i32.add (local.get $y) (i32.const 1)) (local.get $h))))
      ;; lay the two lines side by side, widened
      (local.set $pa (i32.add (local.get $src) (i32.shl (i32.mul (local.get $y) (local.get $w)) (i32.const 2))))
      (local.set $pb (i32.add (local.get $src) (i32.shl (i32.mul (local.get $y1) (local.get $w)) (i32.const 2))))
      (local.set $q (local.get $pair)) (local.set $x (i32.const 0))
      (block $dx (loop $lx
        (br_if $dx (i32.ge_s (local.get $x) (local.get $w)))
        (f64.store (local.get $q) (f64.promote_f32 (f32.load (local.get $pa))))
        (f64.store offset=8 (local.get $q) (f64.promote_f32 (f32.load (local.get $pb))))
        (local.set $pa (i32.add (local.get $pa) (i32.const 4))) (local.set $pb (i32.add (local.get $pb) (i32.const 4)))
        (local.set $q (i32.add (local.get $q) (i32.const 16))) (local.set $x (i32.add (local.get $x) (i32.const 1)))
        (br $lx)))
      (local.set $o0 (i32.add (local.get $tmp) (i32.shl (i32.mul (local.get $y) (local.get $ow)) (i32.const 2))))
      (local.set $o1 (i32.add (local.get $tmp) (i32.shl (i32.mul (local.get $y1) (local.get $ow)) (i32.const 2))))
      (local.set $ip (local.get $idx)) (local.set $wp (local.get $wt)) (local.set $i (i32.const 0))
      (block $di (loop $li
        (br_if $di (i32.ge_s (local.get $i) (local.get $ow)))
        (local.set $acc (f64x2.splat (f64.const 0)))
        (local.set $k (local.get $t))
        (block $dk (loop $lk
          (br_if $dk (i32.le_s (local.get $k) (i32.const 0)))
          (local.set $acc (f64x2.add (local.get $acc) (f64x2.mul (v128.load64_splat (local.get $wp))
            (v128.load (i32.add (local.get $pair) (i32.shl (i32.load (local.get $ip)) (i32.const 4)))))))
          (local.set $ip (i32.add (local.get $ip) (i32.const 4))) (local.set $wp (i32.add (local.get $wp) (i32.const 8)))
          (local.set $k (i32.sub (local.get $k) (i32.const 1)))
          (br $lk)))
        ;; line y + 1 first, then line y, so a one-line picture (y1 = y) keeps line y's value (the same value anyway)
        (f32.store (local.get $o1) (f32.demote_f64 (f64x2.extract_lane 1 (local.get $acc))))
        (f32.store (local.get $o0) (f32.demote_f64 (f64x2.extract_lane 0 (local.get $acc))))
        (local.set $o0 (i32.add (local.get $o0) (i32.const 4))) (local.set $o1 (i32.add (local.get $o1) (i32.const 4)))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $li)))
      (local.set $y (i32.add (local.get $y) (i32.const 2)))
      (br $ly))))

  ;; vplane(tmp32, ow, oh, taps, idx32, w32, out32): the vertical pass of resamplePlane, out starts at zero.
  ;; out[j][i] = f32(out[j][i] + w * tmp[r][i]) for each tap in order, skipping a zero (or NaN) weight like the
  ;; JavaScript's `if (!wt) continue`. Four samples at a time (each still its own sum).
  (func (export "vplane") (param $tmp i32) (param $ow i32) (param $oh i32) (param $t i32) (param $idx i32) (param $wv i32) (param $out i32)
    (local $j i32) (local $k i32) (local $wf f32) (local $w2 v128) (local $d i32) (local $r i32) (local $i i32) (local $o4 v128) (local $t4 v128)
    (local $ip i32) (local $wp i32)
    (local.set $ip (local.get $idx)) (local.set $wp (local.get $wv))
    (block $dj (loop $lj
      (br_if $dj (i32.ge_s (local.get $j) (local.get $oh)))
      (local.set $d (i32.add (local.get $out) (i32.shl (i32.mul (local.get $j) (local.get $ow)) (i32.const 2))))
      (local.set $k (i32.const 0))
      (block $dk (loop $lk
        (br_if $dk (i32.ge_s (local.get $k) (local.get $t)))
        (local.set $wf (f32.load (local.get $wp)))
        (if (f32.ne (local.get $wf) (f32.const 0)) (then (if (f32.eq (local.get $wf) (local.get $wf)) (then
          (local.set $w2 (f64x2.splat (f64.promote_f32 (local.get $wf))))
          (local.set $r (i32.add (local.get $tmp) (i32.shl (i32.mul (i32.load (local.get $ip)) (local.get $ow)) (i32.const 2))))
          (local.set $i (i32.const 0))
          (block $di (loop $li
            (br_if $di (i32.gt_s (i32.add (local.get $i) (i32.const 4)) (local.get $ow)))
            (local.set $o4 (v128.load (i32.add (local.get $d) (i32.shl (local.get $i) (i32.const 2)))))
            (local.set $t4 (v128.load (i32.add (local.get $r) (i32.shl (local.get $i) (i32.const 2)))))
            (v128.store (i32.add (local.get $d) (i32.shl (local.get $i) (i32.const 2)))
              (i8x16.shuffle 0 1 2 3 4 5 6 7 16 17 18 19 20 21 22 23
                (f32x4.demote_f64x2_zero (f64x2.add (f64x2.promote_low_f32x4 (local.get $o4)) (f64x2.mul (local.get $w2) (f64x2.promote_low_f32x4 (local.get $t4)))))
                (f32x4.demote_f64x2_zero (f64x2.add
                  (f64x2.promote_low_f32x4 (i8x16.shuffle 8 9 10 11 12 13 14 15 0 1 2 3 4 5 6 7 (local.get $o4) (local.get $o4)))
                  (f64x2.mul (local.get $w2) (f64x2.promote_low_f32x4 (i8x16.shuffle 8 9 10 11 12 13 14 15 0 1 2 3 4 5 6 7 (local.get $t4) (local.get $t4))))))))
            (local.set $i (i32.add (local.get $i) (i32.const 4)))
            (br $li)))
          (block $di1 (loop $li1
            (br_if $di1 (i32.ge_s (local.get $i) (local.get $ow)))
            (f32.store (i32.add (local.get $d) (i32.shl (local.get $i) (i32.const 2)))
              (f32.demote_f64 (f64.add (f64.promote_f32 (f32.load (i32.add (local.get $d) (i32.shl (local.get $i) (i32.const 2)))))
                (f64.mul (f64.promote_f32 (local.get $wf)) (f64.promote_f32 (f32.load (i32.add (local.get $r) (i32.shl (local.get $i) (i32.const 2)))))))))
            (local.set $i (i32.add (local.get $i) (i32.const 1)))
            (br $li1)))))))
        (local.set $ip (i32.add (local.get $ip) (i32.const 4))) (local.set $wp (i32.add (local.get $wp) (i32.const 4)))
        (local.set $k (i32.add (local.get $k) (i32.const 1)))
        (br $lk)))
      (local.set $j (i32.add (local.get $j) (i32.const 1)))
      (br $lj))))
)
