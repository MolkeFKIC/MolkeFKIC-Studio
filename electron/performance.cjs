// SETTINGS > Performance in the desktop app (3 Dec 2026). How much of the computer the app may use, and its caches.
// These only change speed and disk use, never what the app makes. Kept in the app's own settings folder
// (performance.json in userData), because the app's installed files are read-only. The switch Chromium only reads at
// start-up (the graphics card choice) is applied before the app opens, so they need a restart.
const { app, ipcMain, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');

const DEFAULTS = {
  /** ask Windows for the high-performance graphics card (the RTX 4070 on a PC with two) */
  gpuHighPerformance: true,
  /** the file browser's preview cache on disk; oldest previews go first when it is over this, in MB */
  thumbCacheMB: 1024,
};
const file = () => path.join(app.getPath('userData'), 'performance.json');
function read() {
  try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file(), 'utf8')) }; } catch { return { ...DEFAULTS }; }
}
const thumbsDir = () => path.join(app.getPath('userData'), 'thumbs');

/** Call before app.whenReady(): the start-up switches. */
function applySwitches() {
  const s = read();
  if (s.gpuHighPerformance) app.commandLine.appendSwitch('force_high_performance_gpu');
}

function folderSize(dir) {
  let bytes = 0, count = 0; const files = [];
  try {
    for (const n of fs.readdirSync(dir)) {
      try { const st = fs.statSync(path.join(dir, n)); if (st.isFile()) { bytes += st.size; count++; files.push({ n, size: st.size, t: st.atimeMs || st.mtimeMs }); } } catch { /* */ }
    }
  } catch { /* no folder yet */ }
  return { bytes, count, files };
}
/** keep the preview cache under its limit: the least recently used previews go first */
function trimThumbs(limitMB) {
  const { bytes, files } = folderSize(thumbsDir());
  let over = bytes - limitMB * 2 ** 20;
  if (over <= 0) return;
  files.sort((a, b) => a.t - b.t);
  for (const f of files) { if (over <= 0) break; try { fs.unlinkSync(path.join(thumbsDir(), f.n)); over -= f.size; } catch { /* */ } }
}

function wire() {
  setTimeout(() => trimThumbs(read().thumbCacheMB), 5000);   // a quiet tidy after start-up
  ipcMain.handle('perf:get', async () => {
    const s = read();
    const th = folderSize(thumbsDir());
    let gpu = null; try { gpu = await app.getGPUInfo('basic'); } catch { /* */ }
    const dev = (gpu && gpu.gpuDevice) || [];
    return {
      settings: s, defaults: DEFAULTS,
      system: { threads: os.cpus().length, totalGB: os.totalmem() / 2 ** 30, freeGB: os.freemem() / 2 ** 30, cpu: (os.cpus()[0] || {}).model || '' },
      gpus: dev.map((d) => ({ active: !!d.active, vendorId: d.vendorId, deviceId: d.deviceId, driver: d.driverVersion || '' })),
      gpuStatus: app.getGPUFeatureStatus(),
      folders: { settings: app.getPath('userData'), thumbs: thumbsDir() },
      thumbs: { bytes: th.bytes, count: th.count },
      chromiumCacheBytes: await session.defaultSession.getCacheSize(),
      running: { gpuHighPerformance: app.commandLine.hasSwitch('force_high_performance_gpu') },
    };
  });
  ipcMain.handle('perf:set', (_e, patch) => {
    const s = { ...read() };
    for (const k of Object.keys(DEFAULTS)) if (patch && k in patch) s[k] = typeof DEFAULTS[k] === 'boolean' ? !!patch[k] : Math.max(0, Number(patch[k]) || 0);
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(s, null, 1));
    trimThumbs(s.thumbCacheMB);
    return s;
  });
  ipcMain.handle('perf:clearThumbs', () => { try { fs.rmSync(thumbsDir(), { recursive: true, force: true }); } catch { /* */ } return true; });
  // Chromium's own caches: downloaded files and compiled graphics-card programs (shaders). Never your saved work.
  ipcMain.handle('perf:clearChromium', async () => {
    await session.defaultSession.clearCache();
    await session.defaultSession.clearStorageData({ storages: ['shadercache', 'cachestorage'] });
    return true;
  });
  ipcMain.handle('perf:openFolder', (_e, which) => shell.openPath(which === 'thumbs' ? thumbsDir() : app.getPath('userData')));
  ipcMain.handle('perf:restart', () => { app.relaunch(); app.exit(0); });
}

module.exports = { applySwitches, wire };
