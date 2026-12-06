// The click-everything robot: opens the app in Chromium and, tab by tab, presses every button, turns every
// tick box, picks every choice in every drop-down and pushes every slider to both ends, in four states:
//   1. fresh   (empty project, nothing selected)
//   2. again   (after the first pass has left things selected and changed)
//   3. undo    (after Ctrl+Z a few times)
//   4. playing (after pressing the tab's PLAY / space)
// Anything that throws an error, or makes the page hang, is written to the report with the control that did it.
// Interface only: it never changes the app or its outputs. Downloads it makes are counted as working exports.
//
// Use: npm run dev   then   node tools/ui-robot.cjs http://localhost:5173/ [tabs,comma,separated] [report.json]
//  or, to test the real desktop app (its save windows, FFmpeg exports and file bridge):
//      npm run build   then   xvfb-run -a node tools/ui-robot.cjs electron [tabs] [report.json]
//  In the desktop app every save window answers with a file in a scratch folder, and the robot then checks that
//  each export really wrote a file with something in it.
const { chromium, _electron } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
const url = process.argv[2] || 'http://localhost:5173/';
const ELECTRON = url === 'electron';
const ALL = ['start', 'caption', 'paint', 'chain', 'audio', 'music', 'edit', 'dve', 'home', 'texture', 'print', 'camcorder', 'menus', 'settings', 'files', 'help'];
const TABS = process.argv[3] ? process.argv[3].split(',') : ALL;
const outFile = process.argv[4] || 'ui-robot-report.json';
const ROOT = { start: '#start', caption: '#app', paint: '#paint', chain: '#chain', audio: '#audio', music: '#music', edit: '#edit', dve: '#dve', home: '#home', texture: '#texture', print: '#print', camcorder: '#camcorder', menus: 'header.brand', settings: '#settings-panel', files: '#files-panel', help: '.helpwin' };
// the drop-downs and windows of the top bar: the robot opens them again before every action
const PANEL = { settings: '#settings-toggle', files: '#files-toggle', help: '#help-toggle' };
const isTab = (t) => !['menus', 'settings', 'files', 'help'].includes(t);
// Buttons the robot leaves alone: ones that leave the page or close the app.
// Sample files the robot loads when a button asks for one (picture, sound, video). Make them with tools/ui-robot-samples.sh.
const SAMPLES = process.env.ROBOT_SAMPLES || '';
const SKIP = /quit|exit app|reload app|restart app|restart now|close and reopen/i;

(async () => {
  const browser = ELECTRON ? null : await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const report = { url, when: new Date().toISOString(), tabs: {} };
  for (const tab of TABS) {
    let ctx, page, app = null, saveDir = '';
    const r = { errors: [], hangs: [], downloads: [], popups: 0, controls: 0, saved: [] };
    if (ELECTRON) {
      saveDir = fs.mkdtempSync(path.join(os.tmpdir(), `robot-${tab}-`));
      const userData = path.join(saveDir, '_userdata');
      app = await _electron.launch({ executablePath: require(path.join(__dirname, '..', 'node_modules', 'electron')), args: [path.join(__dirname, '..'), `--user-data-dir=${userData}`, '--no-sandbox', '--autoplay-policy=no-user-gesture-required'], env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' } });
      // every save / open window answers at once: saves go to the scratch folder, opens get a sample file
      await app.evaluate(({ dialog, session }, [dir, samples]) => {
        const rq = (m) => process.getBuiltinModule(m); const p = rq('path');
        let n = 0;
        dialog.showSaveDialog = async (_w, o) => { o = o || _w || {}; const base = p.basename(o.defaultPath || 'export') || 'export'; const ext = !p.extname(base) && o.filters?.[0]?.extensions?.[0] && o.filters[0].extensions[0] !== '*' ? '.' + o.filters[0].extensions[0] : ''; return { canceled: false, filePath: p.join(dir, `${++n}_${base}${ext}`) }; };
        dialog.showOpenDialog = async (_w, o) => {
          o = o || _w || {};
          if ((o.properties || []).includes('openDirectory')) { const d = p.join(dir, `folder_${++n}`); rq('fs').mkdirSync(d, { recursive: true }); return { canceled: false, filePaths: [d] }; }
          const ext = (o.filters || []).flatMap((f) => f.extensions || []).join(' ');
          if (!samples) return { canceled: true, filePaths: [] };
          const f = /mp4|mov|webm|mkv/.test(ext) ? 'sample.webm' : /wav|mp3|aif|flac|ogg/.test(ext) ? 'sample.wav' : /png|jpe?g|bmp|gif/.test(ext) || !ext ? 'sample.png' : null;
          return f ? { canceled: false, filePaths: [p.join(samples, f)] } : { canceled: true, filePaths: [] };
        };
        dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
        session.defaultSession.on('will-download', (_e, item) => item.setSavePath(p.join(dir, `${++n}_dl_${item.getFilename()}`)));
      }, [saveDir, SAMPLES]);
      ctx = app.context();
      page = await new Promise((res) => { const look = () => { const w = app.windows().find((x) => /index\.html/.test(x.url())); if (w) res(w); else setTimeout(look, 300); }; look(); });
    } else {
      ctx = await browser.newContext({ viewport: { width: 1600, height: 950 }, acceptDownloads: true });
      page = await ctx.newPage();
    }
    report.tabs[tab] = r;
    let last = '(loading)';
    const seen = new Set();
    const err = (kind, msg) => r.errors.push({ kind, control: last, message: String(msg).slice(0, 600) });
    const collect = async () => {
      const list = await page.evaluate(() => { const l = window.__robotErrs || []; window.__robotErrs = []; return l; }).catch(() => []);
      for (const e of list) {
        if (e.kind === 'console' && /favicon|Failed to load resource|net::ERR|AudioContext was not allowed/.test(e.message)) continue;
        const key = e.kind + '|' + e.control + '|' + e.message.slice(0, 200);
        if (seen.has(key)) continue; seen.add(key); r.errors.push(e);
      }
    };
    page.on('dialog', (d) => { d.type() === 'prompt' ? d.accept('robot').catch(() => {}) : d.accept().catch(() => {}); });
    page.on('download', (d) => { r.downloads.push({ control: last, file: d.suggestedFilename() }); d.cancel().catch(() => {}); });
    // A file chooser: on the first pass it is cancelled (an empty project); after that the robot picks a sample
    // file of the kind the button asks for, so the tabs are also tested with something loaded.
    let curPass = 'fresh';
    page.on('filechooser', async (fc) => {
      if (curPass === 'fresh' || !SAMPLES) return;
      const acc = (await fc.element().getAttribute('accept').catch(() => '')) || '';
      const pick = /json|studiocg|\.mid|\.textemplate|\.zip|\.osd|\.cube/i.test(acc) && !/image|audio|video/.test(acc) ? null
        : /video|\.mp4|\.mov|\.webm/i.test(acc) ? 'sample.webm' : /audio|\.wav|\.mp3/i.test(acc) ? 'sample.wav' : 'sample.png';
      if (!pick) return;
      const files = fc.isMultiple() && pick === 'sample.png' ? ['sample.png', 'sample.jpg'] : [pick];
      await fc.setFiles(files.map((f) => SAMPLES + '/' + f)).catch(() => {});
    });
    ctx.on('page', (p) => { if (p !== page) { r.popups++; setTimeout(() => p.close().catch(() => {}), 300); } });
    await (ELECTRON ? ctx : page).addInitScript(() => {
      // every error is written down with the control being used when it happened
      window.__robotErrs = [];
      const note = (kind, m) => window.__robotErrs.push({ kind, control: window.__robotLast || '(loading)', message: String(m).slice(0, 600) });
      addEventListener('error', (e) => note('crash', e.error?.stack?.split('\n').slice(0, 4).join(' | ') || e.message));
      addEventListener('unhandledrejection', (e) => note('crash (promise)', e.reason?.stack?.split('\n').slice(0, 4).join(' | ') || e.reason));
      const ce = console.error.bind(console);
      console.error = (...a) => { note('console', a.map((x) => (x && x.stack) || String(x)).join(' ')); ce(...a); };
      // pressing Cancel in the browser's save / open windows
      const cancel = () => Promise.reject(new DOMException('The user aborted a request.', 'AbortError'));
      window.showSaveFilePicker = cancel; window.showOpenFilePicker = cancel; window.showDirectoryPicker = cancel;
      try { localStorage.setItem('fkic.mode', 'caption'); } catch { /* */ }
    });
    if (ELECTRON) { await page.reload(); await page.waitForTimeout(3000); } else { await page.goto(url); await page.waitForTimeout(2500); }
    const sel = ROOT[tab];
    if (isTab(tab)) { last = 'tab ' + tab; await page.evaluate((t) => window.fkicGo(t), tab); await page.waitForTimeout(['chain', 'camcorder', 'print'].includes(tab) ? 6000 : 2000); }

    // One action on control number i (counted among the visible ones). Returns its label, or null past the end.
    const act = async (i, kind) => {
      const run = page.evaluate(([sel, i, kind, skip]) => {
        const root = document.querySelector(sel); if (!root) return null;
        const vis = (e) => { if (e.disabled) return false; const r = e.getBoundingClientRect(); return (r.width > 0 && r.height > 0 && e.offsetParent !== null) || (e.type === 'range' && e.offsetParent !== null); };
        const q = kind === 'button' ? 'button, [role=button], .btn' : kind === 'select' ? 'select' : kind === 'check' ? 'input[type=checkbox], input[type=radio]' : kind === 'range' ? 'input[type=range]' : 'input[type=number], input[type=text], input:not([type]), textarea';
        const list = [...root.querySelectorAll(q)].filter(vis);
        const e = list[i]; if (!e) return null;
        const label = (kind + ': ' + (e.title || e.textContent || e.name || e.id || e.getAttribute('aria-label') || e.className || '').trim().replace(/\s+/g, ' ').slice(0, 70)) + ` [#${i}]`;
        if (new RegExp(skip, 'i').test(label)) return label + ' (skipped)';
        window.__robotLast = window.__robotPass + ' ' + label;
        const fire = (t) => e.dispatchEvent(new Event(t, { bubbles: true }));
        if (kind === 'button' || kind === 'check') { document.querySelectorAll('[data-robot-target]').forEach((x) => x.removeAttribute('data-robot-target')); e.setAttribute('data-robot-target', ''); return label + ' @click'; }
        else if (kind === 'select') { const n = e.options.length; for (let k = 0; k < n; k++) { e.selectedIndex = k; fire('input'); fire('change'); } e.selectedIndex = Math.floor(n / 2); fire('input'); fire('change'); }
        else if (kind === 'range') { for (const v of [e.min || '0', e.max || '100', e.defaultValue]) { e.value = v; fire('input'); fire('change'); } }
        else { const old = e.value; for (const v of e.type === 'number' ? ['', '-99999', '99999', old] : ['', 'robot ✓ é 😀', old]) { e.value = v; fire('input'); fire('change'); } }
        return label;
      }, [sel, i, kind, tab === 'help' ? SKIP.source + '|window of its own' : SKIP.source]);
      const t = new Promise((res) => setTimeout(() => res('HANG'), 15000));
      let got = await Promise.race([run, t]).catch((e) => 'ERR ' + e.message);
      if (typeof got === 'string' && got.endsWith(' @click')) {
        // a real mouse click (like a person's), so downloads, full screen and sound are allowed to start
        got = got.slice(0, -7);
        const c = page.click('[data-robot-target]', { force: true, timeout: 4000, noWaitAfter: true }).then(() => got, async () => {
          await page.evaluate(() => document.querySelector('[data-robot-target]')?.click()).catch(() => {}); return got; });
        got = await Promise.race([c, new Promise((res) => setTimeout(() => res('HANG'), 15000))]).catch((e) => 'ERR ' + e.message);
      }
      return got;
    };

    const openPanel = () => page.evaluate(([b, sel]) => { const p = document.querySelector(sel); if (!p || p.hidden || !p.getClientRects().length) document.querySelector(b)?.click(); }, [PANEL[tab], sel]).catch(() => {});
    if (PANEL[tab]) { await openPanel(); await page.waitForTimeout(800); }
    const pass = async (name) => {
      curPass = name;
      await page.evaluate((n) => { window.__robotPass = n; }, name).catch(() => {});
      for (const kind of ['button', 'check', 'select', 'range', 'text']) {
        for (let i = 0; i < 600; i++) {
          const got = await act(i, kind);
          if (process.env.DEBUG) console.log(name, kind, i, got);
          if (got === null) break;
          if (got === 'HANG') { r.hangs.push({ pass: name, control: last }); await page.waitForTimeout(30000); continue; }
          if (typeof got === 'string' && got.startsWith('ERR ')) { if (/closed|destroyed|navigat/i.test(got)) { err('navigated-away', got); await (ELECTRON ? page.reload() : page.goto(url)).catch(() => {}); await page.waitForTimeout(2000); if (isTab(tab)) await page.evaluate((t) => window.fkicGo(t), tab).catch(() => {}); } continue; }
          last = name + ' ' + got; r.controls++;
          await page.waitForTimeout(kind === 'button' ? 60 : 20);
          await collect();
          // a question box (src/ui/dialog.ts) the button opened: answer it once with its first button (OK or the first
          // choice), so the code that runs after the answer is tested too. Escape below closes any that is left.
          if (kind === 'button') { await page.evaluate(() => document.querySelector('.ui-dlg .key:not(.dark)')?.click()).catch(() => {}); await page.waitForTimeout(30); await collect(); }
          // put the page back in front: close menus and windows a button opened, come back to this tab
          await page.keyboard.press('Escape').catch(() => {});
          if (isTab(tab)) await page.evaluate((t) => { if (!document.querySelector(`.tabstrip .tab.on[data-mode="${t}"]`)) window.fkicGo(t); }, tab).catch(() => {});
          else if (PANEL[tab]) await openPanel();
        }
      }
      await page.waitForTimeout(500); await collect();
    };
    await pass('fresh');
    await pass('again');
    last = 'undo (Ctrl+Z x5)';
    for (let k = 0; k < 5; k++) await page.keyboard.press('Control+z').catch(() => {});
    await pass('undo');
    last = 'play (space)';
    await page.evaluate((s) => { const b = [...document.querySelectorAll(s + ' button')].find((e) => /^\s*(▶|PLAY)/i.test(e.textContent || '') && e.offsetParent); b?.click(); }, sel).catch(() => {});
    await pass('playing');
    if (ELECTRON) {
      await page.waitForTimeout(5000); // let exports still running finish
      for (const f of fs.readdirSync(saveDir)) {
        if (f === '_userdata') continue;
        const st = fs.statSync(path.join(saveDir, f));
        const size = st.isDirectory() ? fs.readdirSync(path.join(saveDir, f)).length + ' files' : st.size;
        r.saved.push({ file: f, size });
        if (size === 0) r.errors.push({ kind: 'empty export', control: f, message: 'an export wrote an empty file or folder' });
      }
      await app.close().catch(() => {});
    } else await ctx.close();
    console.log(`${tab}: ${r.controls} controls, ${r.errors.length} errors, ${r.hangs.length} hangs, ${r.downloads.length} downloads, ${r.saved.length} saved files`);
  }
  fs.writeFileSync(outFile, JSON.stringify(report, null, 1));
  await browser?.close();
})();
