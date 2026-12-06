// TEXTURE tab: sky, Unity preset and single-map view check. Pure maths and file reading, no graphics card needed.
// Run: esbuild tools/texture-light-test.ts --bundle --platform=node --format=esm --log-level=warning --outfile=node_modules/.cache/texture-light-test.mjs && node node_modules/.cache/texture-light-test.mjs
const H = await import('../src/texture/hdr');
const { LIGHTING_HELP } = await import('../src/texture/help-lighting');

let fails = 0, passes = 0;
const ok = (cond: boolean, what: string, detail = '') => { if (cond) passes++; else { fails++; console.log(`FAIL  ${what}${detail ? ' · ' + detail : ''}`); } };
const near = (a: number, b: number, e = 1e-3) => Math.abs(a - b) <= e;

// Unity sun: rotation (50, -30) lands at height 50 and azimuth 60 in this tab's terms; yaw 0 puts the sun on +Z
const s = H.unitySun(50, -30);
ok(near(s.el, 50) && near(s.az, 60, 0.01), 'Unity sun 50/-30 -> az 60, el 50', JSON.stringify(s));
ok(near(H.unitySun(30, 0).az, 90, 0.01), 'yaw 0 -> azimuth 90 (towards +Z)');
ok(near(H.threeIntensity(1), Math.PI), 'Unity intensity 1 -> pi');

// sky turn wraps into one lap
ok(near(H.skyTurn(0), 0) && near(H.skyTurn(90), Math.PI / 2) && near(H.skyTurn(360), 0), 'sky turn 0, 90, 360');
ok(near(H.skyTurn(-180), -Math.PI) && near(H.skyTurn(540), -Math.PI), 'sky turn wraps at 180');

// generated Unity sky: right size, finite, blue-ish up top, lighter at the horizon, grey underneath
const W = 32, Hh = 16, px = H.unitySkyPixels(W, Hh), at = (y: number) => [px[y * W * 4], px[y * W * 4 + 1], px[y * W * 4 + 2]];
ok(px.length === W * Hh * 4 && px.every(Number.isFinite), 'sky: size and finite');
ok(at(0)[2] > at(0)[0] && at(0)[2] > 0.5, 'sky: top is blue');
ok(at(7)[0] > at(0)[0] && at(8)[0] > at(0)[0], 'sky: horizon is lighter than the top');
ok(near(at(Hh - 1)[0], 0.37, 0.05) && near(at(Hh - 1)[2], 0.33, 0.05), 'sky: ground is grey');
ok(px.every((v, i) => i % 4 !== 3 || v === 1), 'sky: alpha 1');
ok(px.subarray(0, W * 4).every((v, i) => v === px[(i % 4)]), 'sky: a row is one colour all round');

// reading a Radiance file: 2 x 2 flat pixels. 128/256 * 2^(129-128) = 1
const head = new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 2\n');
const body = new Uint8Array([128, 64, 32, 129, 128, 64, 32, 129, 0, 0, 0, 0, 255, 255, 255, 128]);
const file = new Uint8Array(head.length + body.length); file.set(head); file.set(body, head.length);
const d = H.decodeHdr(file.buffer);
ok(d.width === 2 && d.height === 2 && d.data.length === 16, 'hdr: 2 x 2, 4 floats a pixel', `${d.width}x${d.height} ${d.data.length}`);
ok(near(d.data[0], 1, 0.02) && near(d.data[1], 0.5, 0.02) && near(d.data[2], 0.25, 0.02), 'hdr: first pixel is 1, 0.5, 0.25', Array.from(d.data.slice(0, 3)).join(','));
ok(d.data[8] === 0 && d.data[9] === 0, 'hdr: black pixel stays black');
let msg = ''; try { H.decodeHdr(new TextEncoder().encode('not a picture').buffer); } catch (e) { msg = (e as Error).message; }
ok(msg.includes('.hdr'), 'hdr: a wrong file gives a plain message', msg);

// views: Lit and Colour always, the rest only for sets that have the map; height gives a normal view
const ids = (m: Parameters<typeof H.viewsFor>[0]) => H.viewsFor(m).map(([i]) => i).join(',');
ok(ids(['color']) === 'lit,color', 'views: colour-only set', ids(['color']));
ok(ids(['color', 'height']) === 'lit,color,normal', 'views: height gives a normal view', ids(['color', 'height']));
ok(ids(['color', 'rough', 'metal', 'ao', 'emit', 'normal']) === 'lit,color,normal,ao,rough,metal,emit', 'views: full set', ids(['color', 'rough', 'metal', 'ao', 'emit', 'normal']));

// one channel as grey
const orm = new Float32Array([0.1, 0.5, 0.9, 1, 0.2, 0.6, 1, 1]);
const g = H.channelGrey(orm, 1);
ok(g[0] === 0.5 && g[1] === 0.5 && g[2] === 0.5 && g[3] === 1 && near(g[4], 0.6, 1e-6), 'channel: roughness (green) as grey');
ok(near(H.channelGrey(orm, 2)[0], 0.9, 1e-6) && near(H.channelGrey(orm, 0)[4], 0.2, 1e-6), 'channel: metal and AO pick their own channel');

// preset: Unity default
ok(H.UNITY_PRESET.sky === 'unity' && H.UNITY_PRESET.lighting === 'pbr' && H.UNITY_PRESET.unityIntensity === 1, 'preset values');
ok(LIGHTING_HELP.items.length === 8 && LIGHTING_HELP.items.every(([a, b]) => a && b), 'help has all entries');

console.log(`${fails ? 'FAILED' : 'OK'}: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
