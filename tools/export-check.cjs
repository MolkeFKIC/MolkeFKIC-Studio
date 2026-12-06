// The export check: opens the real desktop app (Electron), and in every tab loads a sample picture / sound / video,
// then presses each export and save button one at a time and waits for it to finish. It reports, for every button,
// the files it wrote and their sizes, and any error or "failed" message. A button that writes nothing, or an empty
// file, is a broken export. Interface only: it never changes the app or its outputs.
//
// Use: npm run build   then   sh tools/ui-robot-samples.sh /tmp/samples
//      ROBOT_SAMPLES=/tmp/samples xvfb-run -a node tools/export-check.cjs [tabs,comma,separated] [report.json]
const { _electron } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
const TABS = (process.argv[2] || 'caption,paint,chain,audio,music,edit,dve,home,texture,print,camcorder').split(',');
const outFile = process.argv[3] || 'export-check-report.json';
const SAMPLES = process.env.ROBOT_SAMPLES || '';
const ROOT = { caption: '#app', paint: '#paint', chain: '#chain', audio: '#audio', music: '#music', edit: '#edit', dve: '#dve', home: '#home', texture: '#texture', print: '#print', camcorder: '#camcorder' };
const LOAD = /^(open|import|load|add (a )?(picture|photo|video|sound|file)|picture in|open picture|import sounds|bring in|open file|add media|open a picture)/i;
const EXPORT = process.env.ONLY ? new RegExp(process.env.ONLY) : /export|save|^send|render|stinger|frames|png|\bmp3\b|\bwav\b|\bmidi\b|\bzip\b|unity|\bpsd\b|sprite|sheet|look file|lut|\.cube|for unity|display alone/i;
const NOT = /save as (new|my|preset)|saved looks|autosave|undo|history|stop|cancel|\bopen\b|import|preset|tick|guide|^save look$/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const listFiles = (d) => { const out = []; const walk = (p) => { for (const f of fs.readdirSync(p)) { const q = path.join(p, f); const st = fs.statSync(q); if (st.isDirectory()) { if (f !== '_userdata' && f !== '_samples') walk(q); } else out.push([path.relative(d, q), st.size]); } }; walk(d); return out; };

(async () => {
  const report = { when: new Date().toISOString(), tabs: {} };
  for (const tab of TABS) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `export-${tab}-`));
    const r = { buttons: [], errors: [] };
    report.tabs[tab] = r;
    const app = await _electron.launch({ executablePath: require(path.join(__dirname, '..', 'node_modules', 'electron')),
      args: [path.join(__dirname, '..'), `--user-data-dir=${path.join(dir, '_userdata')}`, '--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
    await app.evaluate(({ dialog, session }, [d, samples]) => {
      const p = process.getBuiltinModule('path'), f = process.getBuiltinModule('fs');
      let n = 0;
      globalThis.__label = 'x';
      const clean = (s) => String(s).replace(/[^\w.-]+/g, '_').slice(0, 40);
      dialog.showSaveDialog = async (_w, o) => { o = o || _w || {}; const base = p.basename(o.defaultPath || 'export') || 'export'; const ext = !p.extname(base) && o.filters?.[0]?.extensions?.[0] && o.filters[0].extensions[0] !== '*' ? '.' + o.filters[0].extensions[0] : ''; const sub = p.join(d, clean(globalThis.__label)); f.mkdirSync(sub, { recursive: true }); return { canceled: false, filePath: p.join(sub, `${++n}_${base}${ext}`) }; };
      dialog.showOpenDialog = async (_w, o) => {
        o = o || _w || {};
        if ((o.properties || []).includes('openDirectory')) { const sub = p.join(d, clean(globalThis.__label), `folder_${++n}`); f.mkdirSync(sub, { recursive: true }); return { canceled: false, filePaths: [sub] }; }
        const ext = (o.filters || []).flatMap((x) => x.extensions || []).join(' ');
        const pick = /mp4|mov|webm|mkv/.test(ext) ? 'sample.webm' : /wav|mp3|aif|flac|ogg/.test(ext) ? 'sample.wav' : /png|jpe?g|bmp|gif|exr/.test(ext) || !ext ? 'sample.png' : null;
        return pick && samples ? { canceled: false, filePaths: [p.join(samples, pick)] } : { canceled: true, filePaths: [] };
      };
      dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
      session.defaultSession.on('will-download', (_e, item) => { const sub = p.join(d, clean(globalThis.__label)); f.mkdirSync(sub, { recursive: true }); item.setSavePath(p.join(sub, `${++n}_${item.getFilename()}`)); });
    }, [dir, SAMPLES]);
    let page; while (!(page = app.windows().find((w) => /index\.html/.test(w.url())))) await sleep(300);
    await page.context().addInitScript(() => {
      window.__errs = [];
      addEventListener('error', (e) => window.__errs.push('crash: ' + (e.error?.stack || e.message).split('\n').slice(0, 3).join(' | ')));
      addEventListener('unhandledrejection', (e) => window.__errs.push('crash (promise): ' + (e.reason?.stack || e.reason)));
      // "failed" and "couldn't" messages the app shows on its status lines
      // progress messages ("FRAME 12 OF 50", "Mixing…") mean an export is still working
      window.__progressAt = 0;
      new MutationObserver((ms) => { for (const m of ms) { const t = (m.target.textContent || '').slice(0, 300); if (/\d+\s*(of|\/)\s*\d+|…|working|exporting|rendering|making|mixing|encoding|starting/i.test(t) && !/done|finished|saved|exported/i.test(t)) window.__progressAt = Date.now(); } })
        .observe(document.documentElement, { childList: true, subtree: true, characterData: true });
      new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { const t = (n.textContent || '').trim(); if (/fail|couldn'?t|can'?t|error|not (a|an) |needs the desktop/i.test(t) && t.length < 400) window.__errs.push('message: ' + t); } })
        .observe(document.documentElement, { childList: true, subtree: true });
    });
    page.on('crash', () => r.errors.push({ button: '(page)', errs: ['the page crashed (out of memory?)'] }));
    page.on('filechooser', async (fc) => { const acc = (await fc.element().getAttribute('accept').catch(() => '')) || ''; const pick = /video/.test(acc) ? 'sample.webm' : /audio|\.wav/.test(acc) ? 'sample.wav' : /image|png|jpg/.test(acc) || !acc ? 'sample.png' : null; if (pick && SAMPLES) await fc.setFiles(path.join(SAMPLES, pick)).catch(() => {}); });
    await page.reload(); await sleep(3500);
    await page.evaluate((t) => window.fkicGo(t), tab); await sleep(['chain', 'camcorder', 'print'].includes(tab) ? 7000 : 2500);
    const sel = ROOT[tab];
    const buttons = () => page.evaluate((sel) => [...document.querySelector(sel).querySelectorAll('button')].filter((b) => b.offsetParent && !b.disabled)
      .map((b, i) => ({ i, text: (b.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60), title: (b.title || '').slice(0, 120) })), sel);
    const press = async (b) => {
      await app.evaluate((_x, l) => { globalThis.__label = l; }, b.text || b.title);
      await page.evaluate(([sel, text, title]) => { const x = [...document.querySelector(sel).querySelectorAll('button')].find((e) => e.offsetParent && (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60) === text && (e.title || '').slice(0, 120) === title); x?.setAttribute('data-x', '1'); }, [sel, b.text, b.title]);
      await page.click('[data-x]', { timeout: 5000 }).catch(() => {});
      await page.evaluate(() => document.querySelectorAll('[data-x]').forEach((e) => e.removeAttribute('data-x'))).catch(() => {});
      // the app's own question boxes (DVE's "Which effects?"): take the first answer, like a person going with the default
      for (let k = 0; k < 3; k++) {
        await sleep(500);
        const asked = await page.evaluate(() => { const b = document.querySelector('.ui-dlg-opts button, [role=dialog]:not([hidden]) .dlg-opts button'); if (b) { b.setAttribute('data-x', '1'); return true; } return false; }).catch(() => false);
        if (!asked) break;
        await page.click('[data-x]', { timeout: 5000 }).catch(() => {});
        await page.evaluate(() => document.querySelectorAll('[data-x]').forEach((e) => e.removeAttribute('data-x'))).catch(() => {});
      }
    };
    const settle = async (max, b) => {
      // wait until the files stop growing and no "Stop" button / progress is showing
      // (a "busy" sign with no file growing for 4 minutes is taken as stuck: something that plays or loops)
      let last = '', still = 0, quiet = 0;
      for (let t = 0; t < max * 1000; t += 1000) {
        await sleep(1000);
        // busy: a Stop button is showing, or the button just pressed is greyed out while it works
        const busy = await page.evaluate((t) => Date.now() - window.__progressAt < 2500 || [...document.querySelectorAll('button')].some((x) => x.offsetParent && ((/^(■ )?(stop|cancel)/i.test((x.textContent || '').trim()) && /export|render|save/i.test(x.textContent + x.title)) || (t && x.disabled && (x.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60) === t))), b?.text).catch(() => false);
        // the app's own log (electron/logs.cjs) says when an FFmpeg export starts and ends: busy while one is open
        let log = ''; try { const ld = path.join(dir, '_userdata', 'logs'); for (const f of fs.readdirSync(ld)) log += fs.readFileSync(path.join(ld, f), 'utf8'); } catch { /* no log yet */ }
        const opened = (log.match(/export started: /g) || []).length, closed = (log.match(/export \S.* (finished|cancelled|failed)/g) || []).length;
        const ffmpegBusy = opened > closed;
        const now = JSON.stringify(listFiles(dir));
        if (process.env.DEBUG) console.log(t, busy, now.length);
        quiet = now === last ? quiet + 1 : 0;
        if (quiet > 240) { r.stuck = (r.stuck || []).concat(b?.text ?? '(loading)'); return; }
        if (now === last && !busy && !ffmpegBusy) { if (++still >= 3) return; } else still = 0;
        last = now;
      }
    };
    // 1. load something
    for (const b of (await buttons()).filter((b) => LOAD.test(b.text) && !/folder|kit|tune|edit$|project|template|look|profile/i.test(b.text))) {
      await press(b); await settle(20);
      await page.evaluate((t) => window.fkicGo(t), tab).catch(() => {});
    }
    // 2. every export / save button, one at a time; tabs with menu pages (PAINT: PAINTING ... LIBRARY) on every page
    const done = new Set(), seenLog = new Set();
    try { const ld = path.join(dir, '_userdata', 'logs'); for (const f of fs.readdirSync(ld)) for (const l of fs.readFileSync(path.join(ld, f), 'utf8').split('\n')) seenLog.add(l); } catch { /* */ } // start-up lines
    const pages = [null, ...(await buttons().catch(() => [])).filter((b) => /^[A-Z][A-Z ]{3,11}$/.test(b.text))];
    for (const pg of pages) {
    if (pg) { await press(pg); await sleep(400); }
    for (let round = 0; round < 3 && !page.isClosed(); round++) {
      for (const b of await buttons().catch(() => [])) {
        const key = b.text + '|' + b.title;
        if (done.has(key) || !EXPORT.test(b.text + ' ' + b.title) || NOT.test(b.text)) continue;
        done.add(key);
        const before = new Set(listFiles(dir).map(([f]) => f));
        await page.evaluate(() => { window.__errs = []; });
        if (process.env.DEBUG) console.log('press', b.text, '|', b.title.slice(0, 60));
        await press(b); await settle(600, b);
        if (page.isClosed()) { r.errors.push({ button: b.text, errs: ['the app window closed or crashed after this button'] }); break; }
        const made = listFiles(dir).filter(([f]) => !before.has(f));
        const errs = await page.evaluate(() => window.__errs).catch(() => []);
        try { const ld = path.join(dir, '_userdata', 'logs'); for (const f of fs.readdirSync(ld)) for (const l of fs.readFileSync(path.join(ld, f), 'utf8').split('\n')) if (/ (ERROR|WARN) /.test(l) && !seenLog.has(l)) { seenLog.add(l); errs.push('log: ' + l.slice(24, 400)); } } catch { /* */ }
        r.buttons.push({ button: b.text, title: b.title, files: made, messages: errs });
        if (errs.some((e) => /^crash/.test(e))) r.errors.push({ button: b.text, errs });
        if (made.some(([, s]) => s === 0)) r.errors.push({ button: b.text, errs: ['wrote an empty file'] });
        await page.keyboard.press('Escape').catch(() => {});
        await page.evaluate((t) => window.fkicGo(t), tab).catch(() => {});
        if (pg) await press(pg);
      }
    }
    }
    await app.close().catch(() => {});
    console.log(`${tab}: ${r.buttons.length} export buttons, ${r.buttons.filter((b) => b.files.length).length} wrote files, ${r.errors.length} problems (${dir})`);
  }
  fs.writeFileSync(outFile, JSON.stringify(report, null, 1));
})();
