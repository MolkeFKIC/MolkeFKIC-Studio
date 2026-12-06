// The app's log files (4 Dec 2026). Each time MolkeFKIC Studio starts it writes one plain-text log in the app's own
// settings folder (on Windows: %APPDATA%\MolkeFKIC Studio\logs). It records what the app did (tabs, buttons, exports,
// FFmpeg) and every problem, so when something goes wrong the log says what happened.
//
// Privacy: the log never holds your Windows user name, the computer's name or an email address: they are swapped
// for <user>, <pc> and <email> before anything is written, and your home folder is written as ~. File names you
// open or save are kept (they help find the problem). Nothing is ever sent anywhere: the log stays on this computer
// until you save a copy and send it yourself.
const { app, ipcMain, dialog, shell, BrowserWindow, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');

const KEEP_LOGS = 20;              // the newest 20 session logs are kept, older ones are deleted
const MAX_BYTES = 20 * 2 ** 20;    // one session's log stops growing at 20 MB (says so)
const MAX_LINE = 4000;             // one entry is cut at this many characters
const SLOW_CALL_S = 120;           // a desktop call still waiting after this long is reported as stuck
// calls that may rightly take a long time (a dialog waiting for you, a download, speech to text, a whole sound mix)
const MAY_TAKE_LONG = /^(file:pick|files:pick|whisper:|media:mixAudio|media:decodeAudio|media:encodeMp3|media:encodeFinish|log:save|perf:)/;

let dir = '', file = '', fd = null, written = 0, stopped = false, started = Date.now();
let last = '', repeats = 0;
const recent = [];                 // the last 600 lines, for the LOG page and saved copies
let sendProblem = () => {};       // set by main.cjs: shows a warning box in the app
let previousCrashed = null;        // the last session's log, if that session didn't close properly

// ---------- privacy ----------
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const scrubbers = [];
function buildScrubbers() {
  const home = os.homedir();
  let user = ''; try { user = os.userInfo().username; } catch { /* */ }
  const pc = os.hostname();
  if (home) { scrubbers.push([new RegExp(esc(home), 'gi'), '~']); scrubbers.push([new RegExp(esc(home.replace(/\\/g, '/')), 'gi'), '~']); }
  if (user && user.length > 2) scrubbers.push([new RegExp(esc(user), 'gi'), '<user>']);
  if (pc && pc.length > 2) scrubbers.push([new RegExp(esc(pc), 'gi'), '<pc>']);
  scrubbers.push([/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>']);
}
function scrub(s) { for (const [re, to] of scrubbers) s = s.replace(re, to); return s; }

// ---------- writing ----------
const stamp = (d = new Date()) => d.toISOString().replace('T', ' ').slice(0, 23);
function writeRaw(text) {
  recent.push(text); if (recent.length > 600) recent.splice(0, recent.length - 600);
  if (!fd || stopped) return;
  const b = Buffer.from(text + '\n', 'utf8');
  if (written + b.length > MAX_BYTES) { stopped = true; try { fs.writeSync(fd, `${stamp()} WARN  log   This log reached 20 MB and stops here.\n`); } catch { /* */ } return; }
  try { fs.writeSync(fd, b); written += b.length; } catch { /* disk full: keep going without the file */ }
}
function flushRepeats() { if (repeats) { writeRaw(`${stamp()}       (the line above repeated ${repeats} more time${repeats === 1 ? '' : 's'})`); repeats = 0; } }
/** level: info | warn | error | debug. area: where it came from (main, ffmpeg, EDIT, ...). */
function write(level, area, msg, t) {
  let text = scrub(String(msg ?? '')).replace(/\r/g, '');
  if (text.length > MAX_LINE) text = text.slice(0, MAX_LINE) + ' …(cut)';
  const key = `${level}|${area}|${text}`;
  if (key === last) { repeats++; return; }
  flushRepeats(); last = key;
  const lines = text.split('\n');
  writeRaw(`${stamp(t ? new Date(t) : undefined)} ${level.toUpperCase().padEnd(5)} ${String(area).slice(0, 12).padEnd(12)} ${lines[0]}`);
  for (const l of lines.slice(1)) if (l.trim()) writeRaw(`${' '.repeat(43)}${l}`);
}
const log = { info: (a, m) => write('info', a, m), warn: (a, m) => write('warn', a, m), error: (a, m) => write('error', a, m), debug: (a, m) => write('debug', a, m) };

function errText(e) { return e instanceof Error ? (e.stack || e.message) : String(e); }

// ---------- one log per session, the newest 20 kept ----------
function sessionLogs() {
  try { return fs.readdirSync(dir).filter((n) => /^studio-.*\.log$/.test(n)).sort(); } catch { return []; }
}
const CLEAN_END = '=== MolkeFKIC Studio closed normally ===';
function start() {
  buildScrubbers();
  dir = path.join(app.getPath('userData'), 'logs');
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* */ }
  // did the last session close properly?
  const before = sessionLogs();
  const prev = before[before.length - 1];
  if (prev) {
    try {
      const t = fs.readFileSync(path.join(dir, prev), 'utf8');
      if (!t.includes(CLEAN_END)) previousCrashed = prev;
    } catch { /* */ }
  }
  for (const old of before.slice(0, Math.max(0, before.length - (KEEP_LOGS - 1)))) { try { fs.unlinkSync(path.join(dir, old)); } catch { /* */ } }
  const name = `studio-${new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-')}.log`;
  file = path.join(dir, name);
  try { fd = fs.openSync(file, 'a'); } catch { fd = null; }
  writeRaw(`=== MolkeFKIC Studio log ===`);
  writeRaw(summary().join('\n'));
  writeRaw('');
  if (previousCrashed) log.warn('main', `The last session (${previousCrashed}) did not close normally (a crash, a freeze or the computer turning off).`);

  process.on('uncaughtException', (e) => {
    log.error('main', `Uncaught error in the app's background process: ${errText(e)}`);
    sendProblem({ title: 'Something went wrong in the background', text: e && e.message ? e.message : String(e) });
  });
  process.on('unhandledRejection', (e) => log.error('main', `Unhandled failure in the background process: ${errText(e)}`));
  app.on('child-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') log.error('main', `A helper process stopped: ${d.type} (${d.reason}, code ${d.exitCode})${d.name ? ' ' + d.name : ''}`); });
}
function summary() {
  let gpu = '';
  try { const s = app.getGPUFeatureStatus(); gpu = Object.entries(s).filter(([, v]) => !String(v).startsWith('enabled')).map(([k, v]) => `${k}=${v}`).join(', '); } catch { /* */ }
  let ver = 'v' + app.getVersion();
  try { ver = require(path.join(__dirname, '..', 'dist', 'build-info.json')).label || ver; } catch { /* */ }
  return [
    `Started:   ${stamp()} (local time ${new Date().toString().slice(16, 24)})`,
    `App:       MolkeFKIC Studio ${ver}`,
    `System:    ${os.type()} ${os.release()} ${os.arch()}, ${os.cpus().length} threads (${(os.cpus()[0] || {}).model || '?'}), ${Math.round(os.totalmem() / 2 ** 30)} GB memory`,
    `Engine:    Electron ${process.versions.electron}, Chromium ${process.versions.chrome}, Node ${process.versions.node}`,
    `Graphics:  ${gpu ? 'not fully on: ' + gpu : 'all graphics card features on'}`,
  ];
}
function end() { flushRepeats(); writeRaw(`${stamp()} INFO  main         ${CLEAN_END} (ran ${Math.round((Date.now() - started) / 60000)} min)`); try { if (fd) fs.closeSync(fd); } catch { /* */ } fd = null; }

// ---------- every desktop call the page makes: failures and stuck calls are written down ----------
// Wraps ipcMain.handle, so main.cjs, media, performance and whisper are all covered without changing them.
const inFlight = new Map(); let callId = 0;
function watchCalls() {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, async (e, ...args) => {
    const id = ++callId;
    if (!channel.startsWith('log:')) inFlight.set(id, { channel, t: Date.now(), warned: false });
    try { return await fn(e, ...args); }
    catch (err) {
      log.warn('desktop', `${channel} failed: ${err && err.message ? err.message : String(err)}`);
      throw err;
    } finally {
      const c = inFlight.get(id); inFlight.delete(id);
      if (c && c.warned) log.info('desktop', `${channel} finished after ${Math.round((Date.now() - c.t) / 1000)} s`);
    }
  });
  setInterval(() => {
    const now = Date.now();
    for (const c of inFlight.values()) {
      if (c.warned || MAY_TAKE_LONG.test(c.channel) || now - c.t < SLOW_CALL_S * 1000) continue;
      c.warned = true;
      log.error('desktop', `${c.channel} has been waiting for ${SLOW_CALL_S} s: it looks stuck.`);
      sendProblem({ title: 'The app looks stuck', text: `A ${friendly(c.channel)} has been waiting for ${SLOW_CALL_S / 60} minutes with no answer. If nothing is moving, press Cancel or Stop in the tab, then save the log and send it to Claude.` });
    }
  }, 10000).unref();
}
const friendly = (ch) => (ch.startsWith('media:decode') ? 'video read (FFmpeg)' : ch.startsWith('media:encode') ? 'video export (FFmpeg)' : ch.startsWith('media:') ? 'FFmpeg job' : ch.startsWith('files:thumb') ? 'file preview' : `desktop call (${ch})`);

// ---------- the main window: freezes and crashes ----------
function watchWindow(win) {
  let frozeAt = 0;
  win.on('unresponsive', () => { frozeAt = Date.now(); log.error('main', 'The app window stopped responding (frozen).'); });
  win.on('responsive', () => {
    if (!frozeAt) return;
    const s = Math.round((Date.now() - frozeAt) / 1000); frozeAt = 0;
    log.warn('main', `The app window is responding again after ${s} s.`);
    sendProblem({ title: 'The app froze', text: `The app stopped responding for about ${s} seconds, then came back. If it keeps happening, save the log and send it to Claude.` });
  });
  win.webContents.on('render-process-gone', async (_e, d) => {
    log.error('main', `The app's page crashed: ${d.reason} (code ${d.exitCode}).`);
    if (win.isDestroyed()) return;
    const r = await dialog.showMessageBox(win, {
      type: 'error', title: 'MolkeFKIC Studio', noLink: true,
      message: 'The app\'s page crashed.',
      detail: `Reason: ${d.reason}. Work you saved is safe; anything since your last save may be lost.\n\nSave the log and send it to Claude so the cause can be found.`,
      buttons: ['Reload the app', 'Save log for Claude…', 'Quit'], defaultId: 0, cancelId: 2,
    });
    if (r.response === 1) { await saveCopy(win); }
    if (r.response === 2) { app.quit(); return; }
    if (!win.isDestroyed()) win.reload();
  });
  win.webContents.on('preload-error', (_e, p, err) => log.error('main', `The app's desktop bridge failed to load: ${errText(err)}`));
  win.webContents.on('did-fail-load', (_e, code, desc, url, isMain) => { if (isMain) log.error('main', `The app's page failed to load: ${desc} (${code})`); });
  // errors and warnings the page prints (including ones the page's own log missed)
  win.webContents.on('console-message', (_e, level, message, line, source) => {
    if (level < 2) return;   // warnings (2) and errors (3) only
    if (/^Uncaught /.test(message)) return;    // the page's own log (src/log.ts) writes these with more detail
    if (/Electron Security Warning|GL Driver Message \(OpenGL, Performance/.test(message)) return;   // developer-only notes and driver chatter
    write(level === 3 ? 'error' : 'warn', 'console', `${message}${source ? `  (${path.basename(String(source).split('?')[0])}:${line})` : ''}`);
  });
}

// ---------- the copy you send ----------
function readTail(f, maxBytes) {
  try {
    const st = fs.statSync(f); const n = Math.min(st.size, maxBytes);
    const b = Buffer.alloc(n); const h = fs.openSync(f, 'r'); fs.readSync(h, b, 0, n, st.size - n); fs.closeSync(h);
    return (st.size > n ? '…(start cut)\n' : '') + b.toString('utf8');
  } catch { return ''; }
}
function report() {
  flushRepeats();
  const logs = sessionLogs();
  const cur = path.basename(file);
  const prev = logs.filter((n) => n !== cur).pop();
  const parts = [
    'MolkeFKIC Studio problem report',
    `Saved ${stamp()}. Your user name, computer name and email addresses are replaced with <user>, <pc> and <email>.`,
    '',
    '----- this session -----',
    file ? readTail(file, 6 * 2 ** 20) : recent.join('\n'),
  ];
  if (prev) parts.push('', `----- the session before (${prev}${prev === previousCrashed ? ', did not close normally' : ''}) -----`, readTail(path.join(dir, prev), 2 * 2 ** 20));
  return parts.join('\n');
}
async function saveCopy(win) {
  const name = `MolkeFKIC-log-${new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-')}.txt`;
  const r = await dialog.showSaveDialog(win && !win.isDestroyed() ? win : undefined, {
    title: 'Save the log for Claude', defaultPath: path.join(app.getPath('desktop'), name), filters: [{ name: 'Text', extensions: ['txt'] }] });
  if (r.canceled || !r.filePath) return null;
  log.info('log', 'Log copy saved.');
  fs.writeFileSync(r.filePath, report(), 'utf8');
  shell.showItemInFolder(r.filePath);
  return path.basename(r.filePath);
}

function wire(problemSender) {
  sendProblem = problemSender;
  // the page's own log lines arrive in batches
  ipcMain.handle('log:write', (_e, lines) => {
    for (const l of Array.isArray(lines) ? lines.slice(0, 500) : []) if (l && typeof l.msg === 'string') write(['info', 'warn', 'error', 'debug'].includes(l.level) ? l.level : 'info', String(l.area || 'page'), l.msg, Number.isFinite(l.t) && Math.abs(l.t - Date.now()) < 60000 ? l.t : undefined);
    return true;
  });
  ipcMain.handle('log:info', () => ({ folder: scrub(dir), file: path.basename(file), previousCrashed, count: sessionLogs().length }));
  ipcMain.handle('log:recent', () => recent.slice(-400));
  ipcMain.handle('log:save', (e) => saveCopy(BrowserWindow.fromWebContents(e.sender)));
  ipcMain.handle('log:copy', () => { clipboard.writeText(report().slice(-200000)); log.info('log', 'Log copied to the clipboard.'); return true; });
  ipcMain.handle('log:openFolder', () => shell.openPath(dir));
}

module.exports = { start, end, wire, watchCalls, watchWindow, log, errText };
