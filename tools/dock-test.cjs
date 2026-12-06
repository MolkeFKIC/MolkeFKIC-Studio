// npm run test:dock: the dock layout, with real pointer events (the click robot never drags).
// Serves dist/ (npm run build first), opens PAINT and CAPTION in Chromium and checks:
//   - a box dragged to the left dock lands there, above or below the box under the pointer, and no other box vanishes
//   - no two boxes overlap, also after every box is stretched and shrunk with its bottom edge
//   - a drag that the system cancels (pointercancel) leaves no stuck cursor class, ghost or drop line
//   - PAINT's Reset docks puts the boxes back and leaves the picture, the layers and other tabs' layouts as they were
// Usage: node tools/dock-test.cjs   (exit 1 on any failure)
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const DIST = path.join(__dirname, '..', 'dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };

const fails = [];
const check = (ok, what) => { if (!ok) { fails.push(what); console.log('  FAIL ' + what); } };

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('dist/ is missing: run npm run build first'); process.exit(1); }
  const server = http.createServer((req, res) => {
    const f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1600, height: 950 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  await page.addInitScript(() => { try { localStorage.setItem('fkic.mode', 'caption'); } catch { /* */ } });
  await page.goto(url); await page.waitForTimeout(2500);

  const titles = (root, host) => page.evaluate(([root, host]) => {
    const h = document.querySelector(`${root} ${host}`); if (!h) return null;
    return [...h.querySelectorAll(':scope > fieldset')].map((f) => [...f.querySelector(':scope > legend').childNodes].filter((n) => !(n.classList && n.classList.contains('dock-btns'))).map((n) => n.textContent).join('').trim());
  }, [root, host]);
  const allTitles = async (root) => [...(await titles(root, '.dock-left') || []), ...(await titles(root, '.console') || [])].sort();
  const rects = (root) => page.evaluate((root) => [...document.querySelectorAll(`${root} .dock-left:not([hidden]) > fieldset, ${root} .console > fieldset`)].filter((f) => f.offsetParent).map((f) => { const r = f.getBoundingClientRect(); return { t: f.querySelector('legend').textContent.trim(), l: r.left, r: r.right, top: r.top, b: r.bottom, h: r.height }; }), root);
  const noOverlap = async (root, what) => {
    const rs = await rects(root);
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i], b = rs[j];
      if (a.l < b.r - 1 && b.l < a.r - 1 && a.top < b.b - 1 && b.top < a.b - 1) check(false, `${what}: "${a.t}" and "${b.t}" overlap`);
    }
  };
  const legendPoint = (root, title) => page.evaluate(([root, title]) => {
    const lg = [...document.querySelectorAll(`${root} .dock-left > fieldset > legend, ${root} .console > fieldset > legend`)].find((l) => l.firstChild && l.firstChild.textContent.trim() === title);
    if (!lg) return null; lg.scrollIntoView({ block: 'nearest' }); const r = lg.getBoundingClientRect(); return { x: r.left + 10, y: r.top + r.height / 2 };
  }, [root, title]);
  const drag = async (from, to) => {
    await page.mouse.move(from.x, from.y); await page.mouse.down();
    await page.mouse.move(from.x + 20, from.y + 20, { steps: 4 }); await page.mouse.move(to.x, to.y, { steps: 8 }); await page.mouse.up();
    await page.waitForTimeout(150);
  };
  const boxRect = (root, side, title) => page.evaluate(([root, side, title]) => {
    const f = [...document.querySelectorAll(`${root} ${side} > fieldset`)].find((x) => x.querySelector('legend').firstChild.textContent.trim() === title);
    if (!f) return null; const r = f.getBoundingClientRect(); return { l: r.left, r: r.right, top: r.top, b: r.bottom };
  }, [root, side, title]);
  const sideRect = (root) => page.evaluate((root) => { const r = document.querySelector(`${root} .monitor-side`).getBoundingClientRect(); return { l: r.left, top: r.top, b: r.bottom }; }, root);
  const stuck = () => page.evaluate(() => ({ cls: ['resizing', 'resizing-row', 'dragging-box'].filter((c) => document.body.classList.contains(c)), ghost: !!document.querySelector('.drag-ghost, .drop-line, .drop-zone') }));

  async function dockTest(tab, root, a, b, c) {
    console.log(`${tab}: docking`);
    await page.evaluate((t) => window.fkicGo(t), tab); await page.waitForTimeout(2000);
    const before = await allTitles(root);
    if (!a) [a, b, c] = (await titles(root, '.console')).slice(0, 3);
    check(before.length > 4, `${tab}: expected several boxes, found ${before.length}`);
    await noOverlap(root, `${tab} start`);
    // 1. first box to the left edge of the picture
    const sr = await sideRect(root);
    await drag(await legendPoint(root, a), { x: sr.l + 20, y: sr.top + 200 });
    let left = await titles(root, '.dock-left');
    check(left && left.includes(a), `${tab}: "${a}" did not land in the left dock (${left})`);
    // 2. second box above the first one in the dock
    let r = await boxRect(root, '.dock-left', a);
    await drag(await legendPoint(root, b), { x: r.l + 40, y: r.top + 6 });
    left = await titles(root, '.dock-left');
    check(left.indexOf(b) >= 0 && left.indexOf(b) < left.indexOf(a), `${tab}: "${b}" should sit above "${a}" (${left})`);
    // 3. third box below the first one
    r = await boxRect(root, '.dock-left', a);
    await drag(await legendPoint(root, c), { x: r.l + 40, y: r.b - 6 });
    left = await titles(root, '.dock-left');
    check(left.indexOf(c) > left.indexOf(a), `${tab}: "${c}" should sit below "${a}" (${left})`);
    check(JSON.stringify(await allTitles(root)) === JSON.stringify(before), `${tab}: a box vanished or appeared (${(await allTitles(root)).length} of ${before.length})`);
    await noOverlap(root, `${tab} after docking`);
    // 4. the order survives a rebuild of the tab (leave and come back)
    await page.evaluate((t) => window.fkicGo(t === 'paint' ? 'caption' : 'paint'), tab); await page.waitForTimeout(800);
    await page.evaluate((t) => window.fkicGo(t), tab); await page.waitForTimeout(1200);
    check(JSON.stringify(await titles(root, '.dock-left')) === JSON.stringify(left), `${tab}: left dock order changed after leaving and coming back`);
    // 5. stretch and shrink every box with its bottom edge
    const names = await allTitles(root);
    for (const n of names) {
      for (const dy of [60, -300, 200]) {
        const g = await page.evaluate(([root, n]) => {
          const f = [...document.querySelectorAll(`${root} .dock-left > fieldset, ${root} .console > fieldset`)].find((x) => x.querySelector('legend').firstChild.textContent.trim() === n);
          if (!f || f.classList.contains('folded') || !f.offsetParent) return null; f.scrollIntoView({ block: 'nearest' }); const r = f.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom - 3 };
        }, [root, n]);
        if (!g) continue;
        await drag(g, { x: g.x, y: g.y + dy });
      }
    }
    await noOverlap(root, `${tab} after resizing`);
    const small = (await rects(root)).filter((q) => q.h < 20);
    check(small.length === 0, `${tab}: boxes below their minimum height: ${small.map((q) => q.t)}`);
    // 6. a cancelled drag leaves nothing stuck
    const lp = await legendPoint(root, a), gp = await page.evaluate((root) => { const g = document.querySelector(`${root} .console > fieldset:not(.folded) > .box-grip`); if (!g) return null; const r = g.getBoundingClientRect(); return { x: r.left + 20, y: r.top + 3 }; }, root);
    const sp = await page.evaluate((root) => { const s = document.querySelector(`${root} .splitter:not([hidden])`); if (!s) return null; const r = s.getBoundingClientRect(); return { x: r.left + 3, y: r.top + r.height / 2 }; }, root);
    for (const [name, p] of [['title', lp], ['bottom edge', gp], ['splitter', sp]]) {
      if (!p) continue;
      await page.mouse.move(p.x, p.y); await page.evaluate(([x, y]) => { window.__start = document.elementFromPoint(x, y); }, [p.x, p.y]);
      await page.mouse.down(); await page.mouse.move(p.x + 40, p.y + 40, { steps: 3 });
      // the system cancels the pointer: the event goes to the element that captured it (the one pressed)
      await page.evaluate(() => { for (const el of [window.__start, document]) el.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1 })); });
      await page.waitForTimeout(100);
      const s = await stuck();
      check(s.cls.length === 0 && !s.ghost, `${tab}: after a cancelled ${name} drag the page is stuck (${s.cls} ghost=${s.ghost})`);
      await page.mouse.up(); await page.waitForTimeout(100);
    }
    check((await stuck()).cls.length === 0, `${tab}: cursor class left after the drags`);
    await noOverlap(root, `${tab} after cancelled drags`);
  }

  await dockTest('paint', '#paint', 'Layers', 'Colour', 'History');

  // Reset docks: the picture, the layers and the other tabs' layouts do not move
  console.log('paint: reset docks');
  await page.evaluate(() => window.fkicGo('paint')); await page.waitForTimeout(1200);
  const canvas = '#paint .paint-monitor canvas';
  const cb = await page.evaluate((c) => { const r = document.querySelector(c).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, canvas);
  await page.mouse.move(cb.x - 80, cb.y - 40); await page.mouse.down(); await page.mouse.move(cb.x + 80, cb.y + 40, { steps: 12 }); await page.mouse.up();
  await page.waitForTimeout(600);
  const snap = () => page.evaluate((c) => {
    const cv = document.querySelector(c); const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let h = 5381;
    for (let i = 0; i < d.length; i += 7) h = (h * 33 + d[i]) | 0;
    const lay = [...document.querySelectorAll('#paint fieldset')].find((f) => f.querySelector('legend').textContent.includes('Layers'));
    const saved = JSON.parse(localStorage.getItem('fkic.layout') || '{}');
    return { hash: h, rows: lay ? lay.querySelectorAll('.ui-layers > *').length : -1, other: JSON.stringify({ app: saved.dock && saved.dock.app, chain: saved.dock && saved.dock.chain, paneApp: saved.pane && saved.pane.app }) };
  }, canvas);
  const s0 = await snap();
  const moved = await titles('#paint', '.dock-left');
  check(moved.includes('Layers'), 'paint: setup did not leave Layers in the left dock');
  await page.evaluate(() => { const b = [...document.querySelectorAll('#paint button.key')].find((x) => x.textContent.trim() === 'reset docks'); if (!b) throw new Error('no reset docks button'); b.click(); });
  await page.waitForTimeout(500);
  const s1 = await snap();
  check(s0.hash === s1.hash, 'paint: the picture changed after Reset docks');
  check(s0.rows === s1.rows && s1.rows > 0, `paint: layer count changed after Reset docks (${s0.rows} to ${s1.rows})`);
  check(s0.other === s1.other, 'paint: another tab\'s layout changed after Reset docks');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('fkic.layout') || '{}'));
  check(!saved.dock || !saved.dock.paint || Object.keys(saved.dock.paint).length === 0, 'paint: saved places were not cleared');
  check(!(saved.order && saved.order.paint), 'paint: saved order was not cleared');
  const right = await titles('#paint', '.console');
  check(right.includes('Layers') && right.includes('Colour') && right.includes('History'), `paint: boxes did not return to the right column (${right})`);
  check(await page.evaluate(() => !document.querySelector('.float-win')), 'paint: a floating window was left behind');
  await noOverlap('#paint', 'paint after Reset docks');

  // Settings > Reset layout and Reset colours: a pop-up first, then in place (a marker on window survives, so no reload)
  console.log('settings: reset layout in place');
  await page.evaluate(() => { window.__marker = 'alive'; });
  await page.evaluate(() => { const b = [...document.querySelectorAll('#paint fieldset > legend .dock-btn')].find((x) => x.title.startsWith('Dock on the left') && x.closest('fieldset').querySelector('legend').firstChild.textContent.trim() === 'Layers'); if (!b) throw new Error('no dock button'); b.click(); });
  await page.waitForTimeout(300);
  check((await titles('#paint', '.dock-left')).includes('Layers'), 'settings: setup did not put Layers in the left dock');
  const openSettings = async () => { await page.click('#settings-toggle'); await page.waitForTimeout(300); };
  const pressKey = async (name) => { await page.evaluate((n) => { const b = [...document.querySelectorAll('#settings-panel button.key')].find((x) => x.textContent.trim() === n); if (!b) throw new Error('no ' + n); b.click(); }, name); await page.waitForTimeout(300); };
  const dlgButton = async (name) => { await page.evaluate((n) => { const b = [...document.querySelectorAll('.ui-dlg button')].find((x) => x.textContent.trim() === n); if (!b) throw new Error('no dialog button ' + n); b.click(); }, name); await page.waitForTimeout(500); };
  await openSettings();
  const t0 = await snap(); // taken with Settings open: opening it redraws the monitor once, so compare from here
  await pressKey('Reset layout');
  check(await page.evaluate(() => !!document.querySelector('.ui-dlg')), 'settings: Reset layout showed no pop-up');
  await dlgButton('Cancel');
  check((await snap()).hash === t0.hash, 'settings: Cancel changed the picture');
  check((await titles('#paint', '.dock-left')).includes('Layers'), 'settings: Cancel still moved the boxes');
  await pressKey('Reset layout'); await dlgButton('Reset layout');
  check(await page.evaluate(() => window.__marker === 'alive'), 'settings: Reset layout reloaded the page');
  check(!(await titles('#paint', '.dock-left') || []).includes('Layers'), 'settings: Layers stayed in the left dock after Reset layout');
  const t1 = await snap();
  check(t0.hash === t1.hash && t0.rows === t1.rows, `settings: the picture or layers changed after Reset layout (${t0.hash}/${t0.rows} to ${t1.hash}/${t1.rows})`);
  await noOverlap('#paint', 'paint after Reset layout');
  await page.evaluate(() => { document.documentElement.style.setProperty('--probe', '1'); });
  await pressKey('Reset colours'); await dlgButton('Cancel');
  check(await page.evaluate(() => window.__marker === 'alive'), 'settings: Reset colours reloaded the page');
  await pressKey('Reset colours'); await dlgButton('Reset colours');
  check(await page.evaluate(() => window.__marker === 'alive'), 'settings: Reset colours reloaded the page after OK');
  check((await snap()).hash === t0.hash, 'settings: the picture changed after Reset colours');
  await page.click('#settings-toggle'); await page.evaluate(() => window.fkicGo('app')); await page.waitForTimeout(1200);

  await dockTest('caption', '#app').catch((e) => { check(false, 'caption: ' + String(e).slice(0, 200)); });

  // PAINT layers: every layer, the picture row too, moves; a layer under the picture shows through its clear key
  console.log('paint: layers under the picture');
  await page.evaluate(() => window.fkicGo('paint')); await page.waitForTimeout(1000);
  const px = () => page.evaluate(() => window.fkicPaint.flatPx(360, 288));
  const isRed = (c) => c[0] > 150 && c[2] < 120, isBlue = (c) => c[2] > 120 && c[0] < 100;
  await page.evaluate(() => { window.fkicPaint.clearAll(255); window.fkicPaint.addSolid('#ff0000'); });
  check(isRed(await px()), 'layers: a layer over the picture should show red');
  await page.evaluate(() => window.fkicPaint.moveLayerBy(0, -1));
  check((await page.evaluate(() => window.fkicPaint.pictureAt())) === 1, 'layers: moving the only layer down should pass the picture');
  check(isBlue(await px()), 'layers: under a solid picture (key set) the picture should win (blue)');
  await page.evaluate(() => { window.fkicPaint.clearAll(0); window.fkicPaint.addSolid('#ff0000'); window.fkicPaint.moveLayerBy(0, -1); });
  check(isRed(await px()), 'layers: under a picture with the key clear the layer should show through (red)');
  check((await page.evaluate(() => window.fkicPaint.pictureAt())) === 1, 'layers: the picture should sit above one layer');
  await page.evaluate(() => window.fkicPaint.movePicture(-1));
  check((await page.evaluate(() => window.fkicPaint.pictureAt())) === 0, 'layers: the picture row should move down');
  const lockInfo = await page.evaluate(() => { const b = [...document.querySelectorAll('#paint .ui-layer .ui-lock')]; return { n: b.length, bad: b.filter((x) => !x.classList.contains('on') && getComputedStyle(x).opacity !== '0').length }; });
  check(lockInfo.n > 0 && lockInfo.bad === 0, 'layers: an unlocked padlock shows without pointing at the row');
  await page.evaluate(() => window.fkicPaint.clearAll(255));

  // PAINT mixing area: it follows its box on both axes, and a stroke lands under the pointer
  console.log('paint: mixing area');
  await page.evaluate(() => window.fkicGo('paint')); await page.waitForTimeout(1000);
  for (const [w, h] of [[320, 90], [150, 260], [330, 300], [120, 70]]) {
    await page.evaluate(([w, h]) => { const m = document.querySelector('#paint .paint-mixwrap'); m.scrollIntoView(); m.style.width = w + 'px'; m.style.height = h + 'px'; }, [w, h]);
    await page.waitForTimeout(300);
    const info = await page.evaluate(() => { const m = document.querySelector('#paint .paint-mixwrap'), c = m.querySelector('canvas'); return { cw: m.clientWidth, ch: m.clientHeight, w: c.width, h: c.height }; });
    check(info.w === (info.cw & ~1) && info.h === info.ch, `mixing area ${w}x${h}: canvas is ${info.w}x${info.h}, box gives ${info.cw}x${info.ch}`);
    const before = await page.evaluate(() => { const c = document.querySelector('#paint .paint-mix'); return Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data); });
    const r = await page.evaluate(() => { const b = document.querySelector('#paint .paint-mix').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
    const py = r.y + r.h * 0.6;
    await page.mouse.move(r.x + r.w * 0.2, py); await page.mouse.down(); await page.mouse.move(r.x + r.w * 0.5, py, { steps: 8 }); await page.mouse.move(r.x + r.w * 0.8, py, { steps: 8 }); await page.mouse.up();
    const hit = await page.evaluate((before) => { const c = document.querySelector('#paint .paint-mix'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0, sy = 0; for (let i = 0; i < d.length; i += 4) if (d[i] !== before[i] || d[i + 1] !== before[i + 1] || d[i + 2] !== before[i + 2]) { n++; sy += Math.floor(i / 4 / c.width); } return { n, y: n ? sy / n : -1, h: c.height }; }, before);
    check(hit.n > 0 && Math.abs(hit.y - hit.h * 0.6) < 12, `mixing area ${w}x${h}: stroke landed at row ${hit.y.toFixed(1)} of ${hit.h}, pointer was at ${(hit.h * 0.6).toFixed(1)}`);
  }

  check(errors.length === 0, `page errors: ${errors.slice(0, 3).join(' | ')}`);
  await browser.close(); server.close();
  console.log(fails.length ? `dock test: ${fails.length} failure(s)` : 'dock test: all passed');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.log('dock test crashed: ' + (e && e.stack || e)); process.exit(1); });
