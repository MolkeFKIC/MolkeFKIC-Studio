// Makes the HELP window's tour pictures: a screenshot of every tab with its boxes numbered.
// Run it with the app showing in a browser (npm run dev, then: node tools/help-shots.cjs http://localhost:5173/).
// Writes public/help/tour/<tab>.jpg and src/help/tour.json (where each box is, by its title).
// Run it again after a tab's boxes change. Pictures only: it never changes the app or its outputs.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const url = process.argv[2] || 'http://localhost:5173/';
const out = path.join(__dirname, '..', 'public', 'help');
const TABS = process.argv[3] ? process.argv[3].split(',') : ['caption', 'paint', 'chain', 'audio', 'music', 'edit', 'dve', 'home', 'print', 'camcorder', 'texture']; // or just some tabs: node tools/help-shots.cjs <url> texture,paint (the others are kept)
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1600, height: 950 } });
  await p.goto(url); await p.waitForTimeout(2500);
  fs.mkdirSync(path.join(out, 'tour'), { recursive: true });
  const tourFile = path.join(__dirname, '..', 'src', 'help', 'tour.json');
  const tours = process.argv[3] && fs.existsSync(tourFile) ? JSON.parse(fs.readFileSync(tourFile, 'utf8')) : {}; // only some tabs: keep the others
  for (const t of TABS) {
    await p.evaluate((m) => window.fkicGo(m), t);
    await p.waitForTimeout(['chain', 'camcorder', 'print'].includes(t) ? 7000 : 2500);
    const boxes = await p.evaluate(() => {
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 20 && r.height > 10 && r.top < innerHeight - 20 && r.bottom > 40 && e.offsetParent !== null; };
      const name = (fs) => { const lg = fs.querySelector(':scope > legend'); let s = ''; lg?.childNodes.forEach((n) => { if (!(n.classList && n.classList.contains('dock-btns'))) s += n.textContent || ''; }); return s.replace(/^[▾▸]\s*/, '').trim(); };
      const list = [];
      const side = [...document.querySelectorAll('.monitor-side')].find(vis);
      if (side) { const r = side.getBoundingClientRect(); list.push({ title: side.dataset.title || 'Picture', x: r.left + 8, y: r.top + 4, w: r.width, h: r.height }); }
      for (const fs of document.querySelectorAll('fieldset')) {
        if (!vis(fs) || !fs.querySelector(':scope > legend')) continue;
        if (fs.parentElement && fs.parentElement.closest('fieldset')) continue; // boxes inside boxes are part of their box
        const r = fs.getBoundingClientRect(), t = name(fs);
        if (t && !list.some((x) => x.title === t)) list.push({ title: t, x: r.left + 4, y: r.top + 2, w: r.width, h: r.height });
      }
      return list.map((x, i) => ({ n: i + 1, ...x, x: Math.round(x.x), y: Math.round(x.y), w: Math.round(x.w), h: Math.round(x.h) }));
    });
    await p.screenshot({ path: path.join(out, 'tour', `${t}.jpg`), type: 'jpeg', quality: 72 });
    tours[t] = { w: 1600, h: 950, boxes };
    console.log(t, boxes.length, 'boxes:', boxes.map((x) => x.title).join(' | '));
  }
  fs.writeFileSync(tourFile, JSON.stringify(tours, null, 1));
  await b.close();
})();
