// Electron wrapper: shows the MolkeFKIC loading window, then opens the built MolkeFKIC Studio page.
const { app, BrowserWindow, Menu, ipcMain, dialog, shell, protocol } = require('electron');
const { Readable } = require('stream');

// The EDIT tab plays videos and sound with the computer's own decoders (the graphics card's for MP4), straight from
// the file: fkic-media://f/<the file's path, URL-encoded>. Only files the person opened can be read, and seeking
// asks for parts of the file (Range), so a long OBS recording never has to be read whole.
protocol.registerSchemesAsPrivileged([{ scheme: 'fkic-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, bypassCSP: true, corsEnabled: true } }]);
const MIME = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac' };
// the app's page draws these pictures on the graphics card, so they are served as shareable (CORS), or the browser
// would refuse to hand them over
const CORS = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
function serveMedia(req) {
  const file = decodeURIComponent(new URL(req.url).pathname.replace(/^\//, ''));
  if (!mayRead(file)) return new Response('Open the file from the app first.', { status: 403, headers: CORS });
  let st; try { st = fs.statSync(file); } catch { return new Response('Not found', { status: 404, headers: CORS }); }
  const type = MIME[(file.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  if (!m) return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers: { ...CORS, 'Content-Type': type, 'Content-Length': String(st.size), 'Accept-Ranges': 'bytes' } });
  let a = m[1] === '' ? st.size - Number(m[2]) : Number(m[1]), b = m[1] !== '' && m[2] !== '' ? Number(m[2]) : st.size - 1;
  a = Math.max(0, Math.min(a, st.size - 1)); b = Math.max(a, Math.min(b, st.size - 1));
  return new Response(Readable.toWeb(fs.createReadStream(file, { start: a, end: b })), { status: 206,
    headers: { ...CORS, 'Content-Type': type, 'Content-Length': String(b - a + 1), 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Accept-Ranges': 'bytes' } });
}
const fs = require('fs');
const media = require('./media.cjs');
const path = require('path');
const os = require('os');
const launch = require('./launch.json');
const perfSettings = require('./performance.cjs');
const whisper = require('./whisper.cjs');   // EDIT: automatic subtitles from speech
const logs = require('./logs.cjs');         // the log files and the app's problem warnings
perfSettings.applySwitches(); // SETTINGS > Performance: the graphics card start-up switch

const ICON = path.join(__dirname, 'splash', 'icon.png');

function createSplash() {
  const splash = new BrowserWindow({
    width: 720, height: 405, frame: false, resizable: false, movable: true, center: true,
    show: false, skipTaskbar: false, alwaysOnTop: true, backgroundColor: '#e406a2',
    title: 'MolkeFKIC Studio', icon: ICON, webPreferences: { contextIsolation: true },
  });
  const seconds = Math.max(0, Number(launch.splashSeconds) || 0);
  // the version label written by the build (vite.config.ts), the same one the top bar shows
  let version = 'v' + app.getVersion();
  try { version = require(path.join(__dirname, '..', 'dist', 'build-info.json')).label || version; } catch { /* not built yet */ }
  splash.loadFile(path.join(__dirname, 'splash', 'splash.html'), { query: { seconds: String(seconds), version } });
  splash.once('ready-to-show', () => splash.show());
  return { splash, seconds };
}

function createMain() {
  const win = new BrowserWindow({
    width: 1500, height: 980, show: false,
    title: 'MolkeFKIC Studio', icon: ICON,
    backgroundColor: '#1b1d1c',
    webPreferences: { contextIsolation: true, preload: path.join(__dirname, 'preload.cjs') },
  });
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  // a control box opened in its own window (src/ui/layout.ts): a plain app window that can go on another monitor.
  // Nothing else may open a window from the page.
  win.webContents.setWindowOpenHandler(({ url }) => (url === 'about:blank' || url === ''
    ? { action: 'allow', overrideBrowserWindowOptions: { icon: ICON, autoHideMenuBar: true, backgroundColor: '#c0c0c0', minWidth: 240, minHeight: 120,
      webPreferences: { contextIsolation: true } } }
    : { action: 'deny' }));
  return win;
}

// ---------- files and FFmpeg for the TV Chain ----------
// The page may only write inside folders or files the person picked in a dialog this session.
const allowed = new Set();
const allow = (p) => { if (p) allowed.add(path.resolve(p)); return p; };
const mayWrite = (p) => { const r = path.resolve(p); for (const a of allowed) if (r === a || r.startsWith(a + path.sep)) return true; return false; };
const mayRead = (p) => mayWrite(p) || readable.has(path.resolve(p)) || [...readable].some((d) => path.resolve(p).startsWith(d + path.sep));
const readable = new Set();

// ---------- the file manager: recent files, a project folder to browse, an output folder for exports ----------
// Kept in the app's own settings folder. Only paths the person picked or opened (dialog, drop) ever go in, and
// those keep their read (or, for the output folder, write) permission across restarts.
const MEDIA_EXT = /\.(exr|png|jpe?g|webp|bmp|gif|tiff?|mp4|mov|m4v|mkv|avi|mts|m2ts|mxf|webm|mpg|mpeg|dv|wmv|json|cube)$/i;
const filesState = { recent: [], projectFolder: '', outputFolder: '', straightToOutput: false, editMedia: [] };
const statePath = () => path.join(app.getPath('userData'), 'files.json');
function loadFilesState() {
  try { Object.assign(filesState, JSON.parse(fs.readFileSync(statePath(), 'utf8'))); } catch { /* first run */ }
  filesState.recent = (Array.isArray(filesState.recent) ? filesState.recent : []).filter((r) => r && typeof r.path === 'string');
  for (const r of filesState.recent) readable.add(path.resolve(r.path));
  // files and folders used in an edit (EDIT tab) keep their read permission, like recent files
  filesState.editMedia = (Array.isArray(filesState.editMedia) ? filesState.editMedia : []).filter((p) => typeof p === 'string');
  for (const p of filesState.editMedia) readable.add(path.resolve(p));
  if (filesState.projectFolder) readable.add(path.resolve(filesState.projectFolder));
  if (filesState.outputFolder) allow(filesState.outputFolder);
}
function saveFilesState() { try { fs.writeFileSync(statePath(), JSON.stringify(filesState, null, 1)); } catch { /* read-only disk */ } }
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
function publicState() {
  const { editMedia, ...rest } = filesState; void editMedia;
  return { ...rest, recent: filesState.recent.map((r) => ({ ...r, missing: !exists(r.path) })) };
}
function addRecent(p, kind) {
  const r = path.resolve(p);
  filesState.recent = [{ path: r, kind: String(kind || ''), when: new Date().toISOString() }, ...filesState.recent.filter((x) => path.resolve(x.path) !== r)].slice(0, 30);
  readable.add(r); saveFilesState();
}
function browse(dir) {
  const d = path.resolve(dir);
  if (!mayRead(d)) throw new Error('Pick the folder in the file manager first.');
  const entries = [];
  for (const name of fs.readdirSync(d)) {
    if (name.startsWith('.')) continue;
    const full = path.join(d, name);
    let st; try { st = fs.statSync(full); } catch { continue; }
    if (st.isDirectory()) {
      // a capture folder (frame_000000.exr ...): count its frames so the browser can show it as one clip
      let frames = 0, first = '';
      try { const fr = fs.readdirSync(full).filter((n) => /^frame_\d+\.exr$/i.test(n)).sort(); frames = fr.length; first = fr[0] ? path.join(full, fr[0]) : ''; } catch { /* unreadable */ }
      entries.push({ name, path: full, dir: true, size: 0, mtime: st.mtimeMs, frames, first });
    }
    else if (MEDIA_EXT.test(name)) entries.push({ name, path: full, dir: false, size: st.size, mtime: st.mtimeMs });
  }
  entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.dir ? -1 : 1));
  const root = filesState.projectFolder ? path.resolve(filesState.projectFolder) : '';
  const parent = root && d !== root && d.startsWith(root + path.sep) ? path.dirname(d) : '';
  return { dir: d, parent, entries };
}

// previews for the file browser: made by FFmpeg, kept on disk (userData/thumbs) so each file is only done once
const crypto = require('crypto');
let thumbsBusy = 0; const thumbsWaiting = [];
const thumbSlot = () => new Promise((r) => { if (thumbsBusy < 4) { thumbsBusy++; r(); } else thumbsWaiting.push(r); });
const thumbDone = () => { const n = thumbsWaiting.shift(); if (n) n(); else thumbsBusy--; };
async function thumbnail(file, width) {
  if (!mayRead(file)) throw new Error('Pick the folder in the file manager first.');
  const st = fs.statSync(file);
  const dir = path.join(app.getPath('userData'), 'thumbs');
  const key = crypto.createHash('sha1').update(`${path.resolve(file)}|${st.size}|${st.mtimeMs}|${width}`).digest('hex');
  const cached = path.join(dir, key + '.jpg');
  if (exists(cached)) return 'data:image/jpeg;base64,' + fs.readFileSync(cached).toString('base64');
  await thumbSlot();
  try {
    const jpg = await media.thumb(file, width);
    if (!jpg) return null;
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(cached, jpg); } catch { /* no cache, still fine */ }
    return 'data:image/jpeg;base64,' + jpg.toString('base64');
  } finally { thumbDone(); }
}

let mainWin = null;
/** a warning box in the app (src/log.ts shows it); written to the log as well */
function sendProblem(p) { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('log:problem', p); }

function wireIpc() {
  logs.watchCalls();   // first, so every desktop call below is watched for failures and hangs
  logs.wire(sendProblem);
  media.setLog(logs.log, (file, frames) => sendProblem({ title: 'The export looks stuck',
    text: `The export to ${file} has had no new picture for 2 minutes (${frames} frames done). If its progress isn't moving, press Cancel, then save the log and send it to Claude.` }));
  perfSettings.wire();
  whisper.wire(ipcMain, (f) => mayRead(f));
  // the machine, for the TV Chain's Performance settings (threads and memory only)
  ipcMain.handle('sys:info', () => ({ threads: os.cpus().length, totalGB: os.totalmem() / 2 ** 30, cpu: (os.cpus()[0] || {}).model || '' }));
  ipcMain.handle('media:info', () => media.info());
  ipcMain.handle('media:probe', (_e, f) => { readable.add(path.resolve(f)); return media.probe(f); });
  ipcMain.handle('media:decodeOpen', (_e, o) => { if (!mayRead(o.file)) throw new Error('Open the file from the app first.'); return media.decodeOpen(o); });
  ipcMain.handle('media:decodeRead', (_e, id) => media.decodeRead(id));
  ipcMain.handle('media:decodeClose', (_e, id) => media.decodeClose(id));
  ipcMain.handle('media:encodeOpen', (_e, o) => {
    if (!mayWrite(o.file)) throw new Error('Pick where to save first.');
    if (o.audio && !mayRead(o.audio.file)) throw new Error('Open the sound source from the app first.');
    return media.encodeOpen(o);
  });
  // the EDIT tab's sound: one WAV mixed from the clips' own sound and the SOUND track (every source must be readable)
  ipcMain.handle('media:mixAudio', (_e, o) => {
    if (!mayWrite(o.out)) throw new Error('Pick where to save first.');
    for (const part of o.parts || []) if (!part.tone && !mayRead(part.file)) throw new Error(`Open ${path.basename(part.file)} from the app first.`);
    return media.mixAudio(o);
  });
  // the SOUND tab: any file's sound as a WAV, and a WAV saved as MP3
  ipcMain.handle('media:decodeAudio', (_e, f) => { if (!mayRead(f)) throw new Error('Open the file from the app first.'); return media.decodeAudio(f); });
  ipcMain.handle('media:encodeMp3', (_e, o) => { if (!mayWrite(o.out)) throw new Error('Pick where to save first.'); return media.encodeMp3(o); });
  // keep read permission for files an edit uses (only ones already readable: this can't widen access)
  ipcMain.handle('files:keepReadable', (_e, list) => {
    const add = (Array.isArray(list) ? list : []).filter((p) => typeof p === 'string' && mayRead(p)).map((p) => path.resolve(p));
    if (add.length) { filesState.editMedia = [...new Set([...add, ...filesState.editMedia])].slice(0, 3000); saveFilesState(); }
    return add.length;
  });
  ipcMain.handle('media:encodeWrite', (_e, id, d) => media.encodeWrite(id, d));
  ipcMain.handle('media:encodeFinish', (_e, id, c) => media.encodeFinish(id, c));
  ipcMain.handle('file:pickOpen', async (e, o = {}) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
      title: o.title, filters: o.filters, defaultPath: filesState.projectFolder || undefined, properties: o.folder ? ['openDirectory'] : ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    readable.add(path.resolve(r.filePaths[0]));
    return r.filePaths[0];
  });
  ipcMain.handle('file:pickSave', async (e, o = {}) => {
    // a bare name starts in the output folder when there is one
    const def = o.name && !path.isAbsolute(o.name) && filesState.outputFolder ? path.join(filesState.outputFolder, o.name) : o.name;
    const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { title: o.title, defaultPath: def, filters: o.filters });
    if (r.canceled || !r.filePath) return null;
    allow(path.dirname(r.filePath)); // its Run Log goes beside it
    return r.filePath;
  });
  ipcMain.handle('file:pickFolder', async (e) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Pick a folder for the frames', defaultPath: filesState.outputFolder || undefined, properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : allow(r.filePaths[0]);
  });
  ipcMain.handle('file:write', (_e, f, d) => {
    if (!mayWrite(f)) throw new Error('Pick where to save first.');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, Buffer.from(d.buffer, d.byteOffset, d.byteLength));
    return true;
  });
  ipcMain.handle('file:mkdir', (_e, d) => {
    if (typeof d !== 'string' || !mayWrite(d)) throw new Error('Pick where to save first.');
    fs.mkdirSync(d, { recursive: true });
    return true;
  });
  ipcMain.handle('file:read', (_e, f) => { if (!mayRead(f)) throw new Error('Open the file from the app first.'); return new Uint8Array(fs.readFileSync(f)); });
  ipcMain.handle('file:list', (_e, d) => { if (!mayRead(d)) throw new Error('Open the folder from the app first.'); return fs.readdirSync(d); });
  ipcMain.handle('file:show', (_e, f) => { shell.showItemInFolder(f); return true; });
  ipcMain.handle('files:state', () => publicState());
  ipcMain.handle('files:addRecent', (_e, f, kind) => {
    // a path the page got from a dialog or a dropped file (webUtils), for a picture, video, capture folder or look
    if (typeof f !== 'string' || !exists(f)) return publicState();
    const isDir = fs.statSync(f).isDirectory();
    if (!isDir && !MEDIA_EXT.test(f)) return publicState();
    addRecent(f, kind); return publicState();
  });
  ipcMain.handle('files:forget', (_e, f) => {
    filesState.recent = f ? filesState.recent.filter((x) => path.resolve(x.path) !== path.resolve(f)) : [];
    saveFilesState(); return publicState();
  });
  ipcMain.handle('files:pickProject', async (e) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Pick a project folder to browse', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return publicState();
    filesState.projectFolder = r.filePaths[0]; readable.add(path.resolve(r.filePaths[0])); saveFilesState(); return publicState();
  });
  ipcMain.handle('files:pickOutput', async (e) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Pick the folder exports go to', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return publicState();
    filesState.outputFolder = allow(r.filePaths[0]); saveFilesState(); return publicState();
  });
  ipcMain.handle('files:setStraight', (_e, on) => { filesState.straightToOutput = !!on; saveFilesState(); return publicState(); });
  ipcMain.handle('files:browse', (_e, d) => browse(d));
  ipcMain.handle('files:thumb', (_e, f, w) => thumbnail(f, w));
}

app.whenReady().then(() => {
  logs.start();
  Menu.setApplicationMenu(null);
  protocol.handle('fkic-media', serveMedia);
  loadFilesState();
  wireIpc();
  const { splash, seconds } = createSplash();
  const win = createMain(); // loads behind the loading window
  mainWin = win; logs.watchWindow(win);
  let loaded = false, timeUp = false;
  const open = () => {
    if (!loaded || !timeUp || win.isDestroyed()) return;
    win.show();
    if (!splash.isDestroyed()) splash.close();
  };
  win.webContents.once('did-finish-load', () => { loaded = true; open(); });
  // a reload (Ctrl+R) or a crashed page leaves no FFmpeg running behind it
  win.webContents.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) media.closeAll(); });
  win.webContents.on('render-process-gone', () => media.closeAll());   // (logs.cjs reports the crash and offers a reload)
  setTimeout(() => { timeUp = true; open(); }, seconds * 1000);
  // closing the loading window early quits, like any other window
  splash.on('closed', () => { if (!win.isVisible() && !win.isDestroyed()) app.quit(); });
});
// Security (4 Dec 2026 scan): the app's pages only ever show the app's own files. If anything tried to take a window
// to a web address (a link, a redirect), it is stopped, so a web page can never reach the desktop features in
// preload.cjs. Downloads made by the page (blob: links) are not navigations and still work.
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-navigate', (ev, url) => { if (!url.startsWith('file:')) ev.preventDefault(); });
  wc.on('will-redirect', (ev, url) => { if (!url.startsWith('file:')) ev.preventDefault(); });
  wc.on('will-attach-webview', (ev) => ev.preventDefault());
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { media.closeAll(); whisper.cancel(); logs.end(); });
