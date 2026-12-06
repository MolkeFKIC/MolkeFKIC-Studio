// EDIT tab: automatic subtitles from speech (4 Dec 2026, MolkeFKIC's choice: Whisper on the user's own PC, nothing sent online).
// whisper.cpp (MIT, github.com/ggml-org/whisper.cpp) is fetched the first time it is wanted, with the speech model the
// person picks, into the app's own folder (userData/whisper); after that it works offline. The graphics-card (CUDA)
// build is tried first and the plain one is used if it won't start. The sound is mixed to a 16 kHz mono WAV by FFmpeg
// (media.cjs mixAudio), heard by whisper-cli, and its full JSON (every word with its time) goes back to the page.
// While developing, WHISPER_CLI names a whisper-cli to use instead of the downloaded one.
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { app, net } = require('electron');
const media = require('./media.cjs');

/** The speech models offered (whisper.cpp's own files on Hugging Face): name, MB, what the menu says. */
const MODELS = {
  'base': { mb: 142, url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin', dtw: 'base' },
  'small': { mb: 466, url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin', dtw: 'small' },
  'large-v3-turbo-q5_0': { mb: 547, url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin', dtw: 'large.v3.turbo' },
};
const RELEASES = 'https://api.github.com/repos/ggml-org/whisper.cpp/releases/latest';

const dir = () => path.join(app.getPath('userData'), 'whisper');
const modelFile = (m) => path.join(dir(), `ggml-${m}.bin`);
const exeName = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';

function findCli(root) {
  if (!fs.existsSync(root)) return null;
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    const p = path.join(root, e.name);
    if (e.isFile() && e.name.toLowerCase() === exeName) return p;
    if (e.isDirectory()) { const f = findCli(p); if (f) return f; }
  }
  return null;
}
const cliPath = () => process.env.WHISPER_CLI || findCli(path.join(dir(), 'bin'));

/** What is there already. */
function status() {
  const cli = cliPath();
  let build = '';
  try { build = fs.readFileSync(path.join(dir(), 'build.txt'), 'utf8').trim(); } catch { /* */ }
  return {
    cli: !!cli, build: process.env.WHISPER_CLI ? 'from WHISPER_CLI' : build,
    models: Object.keys(MODELS).filter((m) => { try { return fs.statSync(modelFile(m)).size > 1e6; } catch { return false; } }),
    sizes: Object.fromEntries(Object.entries(MODELS).map(([k, v]) => [k, v.mb])),
    folder: dir(),
  };
}

/** Download url to file (via a .part file), telling `tick` how far it has got. */
async function download(url, file, tick) {
  const res = await net.fetch(url, { headers: { 'User-Agent': 'MolkeFKIC-Studio' } });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) from ${new URL(url).host}.`);
  const total = Number(res.headers.get('content-length')) || 0;
  let got = 0;
  const part = file + '.part';
  const body = Readable.fromWeb(res.body);
  body.on('data', (c) => { got += c.length; tick(got, total); });
  await pipeline(body, fs.createWriteStream(part));
  fs.renameSync(part, file);
}

const runQuiet = (exe, args, opts = {}) => new Promise((resolve) => {
  execFile(exe, args, { windowsHide: true, timeout: 60000, ...opts }, (err, so, se) => resolve({ ok: !err, out: String(so) + String(se) }));
});

/** Unpack a .zip into a folder (Windows' own PowerShell; unzip elsewhere). */
async function unzip(zip, to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  const r = process.platform === 'win32'
    ? await runQuiet('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -Force -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${to.replace(/'/g, "''")}'`], { timeout: 300000 })
    : await runQuiet('unzip', ['-o', '-q', zip, '-d', to], { timeout: 300000 });
  if (!r.ok) throw new Error(`Could not unpack Whisper: ${r.out.trim().split('\n').pop()}`);
}

/** Does this whisper-cli start on this PC? (a CUDA build needs an NVIDIA card and driver) */
async function starts(cli) {
  if (!cli) return false;
  const r = await runQuiet(cli, ['--help'], { cwd: path.dirname(cli), timeout: 20000 });
  return /usage|--model/i.test(r.out);
}

/** From a release's files: the newest CUDA build for 64-bit Windows, and the plain one. */
function pickBuilds(assets) {
  const zips = assets.filter((a) => a && /\.zip$/i.test(a.name) && /x64/i.test(a.name) && !/xcframework|source/i.test(a.name));
  const gpu = zips.filter((a) => /cublas|cuda/i.test(a.name)).sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }))[0] || null;
  const plain = zips.filter((a) => !/cublas|cuda|vulkan|openvino|sycl|hip/i.test(a.name));
  const cpu = plain.find((a) => /^whisper-bin-x64\.zip$/i.test(a.name)) || plain.find((a) => /^whisper-(blas-)?bin-x64/i.test(a.name)) || null;
  return { gpu, cpu };
}

let installing = null;
/** Fetch whisper-cli (if missing) and the model (if missing). tell({stage, got, total}) reports progress. */
function install(model, tell) {
  if (installing) return installing;
  installing = (async () => {
    if (!MODELS[model]) throw new Error('Unknown speech model.');
    fs.mkdirSync(dir(), { recursive: true });
    if (!cliPath()) {
      if (process.platform !== 'win32') throw new Error('Whisper downloads itself on Windows only. Set WHISPER_CLI to a whisper-cli while developing.');
      tell({ stage: 'Finding the newest Whisper…' });
      const res = await net.fetch(RELEASES, { headers: { 'User-Agent': 'MolkeFKIC-Studio', Accept: 'application/vnd.github+json' } });
      if (!res.ok) throw new Error(`Could not reach GitHub to fetch Whisper (${res.status}).`);
      const rel = await res.json();
      const { gpu, cpu } = pickBuilds(rel.assets || []);
      // the graphics-card build first (CUDA, for an NVIDIA card), the plain one if that won't start
      const tries = [gpu && ['graphics card (CUDA)', gpu], cpu && ['processor', cpu]].filter(Boolean);
      if (!tries.length) throw new Error(`No Windows build in Whisper ${rel.tag_name || ''}.`);
      let done = false;
      for (const [label, a] of tries) {
        const zip = path.join(dir(), a.name), to = path.join(dir(), 'bin');
        tell({ stage: `Downloading Whisper ${rel.tag_name} (${label})…`, got: 0, total: a.size });
        await download(a.browser_download_url, zip, (got, total) => tell({ stage: `Downloading Whisper ${rel.tag_name} (${label})…`, got, total: total || a.size }));
        tell({ stage: 'Unpacking Whisper…' });
        await unzip(zip, to);
        fs.rmSync(zip, { force: true });
        if (await starts(findCli(to))) { fs.writeFileSync(path.join(dir(), 'build.txt'), `${rel.tag_name} ${label}`); done = true; break; }
        fs.rmSync(to, { recursive: true, force: true });
      }
      if (!done) throw new Error('Whisper was downloaded but would not start on this PC.');
    }
    if (!fs.existsSync(modelFile(model))) {
      const m = MODELS[model];
      tell({ stage: `Downloading the ${model} speech model…`, got: 0, total: m.mb * 1048576 });
      await download(m.url, modelFile(model), (got, total) => tell({ stage: `Downloading the ${model} speech model…`, got, total: total || m.mb * 1048576 }));
    }
    return status();
  })().finally(() => { installing = null; });
  return installing;
}

let current = null;
/** Hear the speech in the mixed parts. o: { parts (as mixAudio), seconds, model, lang }. Returns whisper's JSON. */
async function transcribe(o, tell) {
  const cli = cliPath();
  if (!cli) throw new Error('Whisper is not installed yet.');
  if (!fs.existsSync(modelFile(o.model))) throw new Error('That speech model is not downloaded yet.');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'fkic-whisper-'));
  try {
    tell({ stage: 'Mixing the speech…' });
    const wav = path.join(work, 'speech.wav');
    const m = await media.mixAudio({ out: wav, seconds: o.seconds, parts: o.parts, rate: 16000, channels: 1 });
    if (!m.ok) throw new Error(`The sound mix failed: ${m.error}`);
    const base = path.join(work, 'speech');
    const threads = Math.max(1, Math.min(16, os.cpus().length - 1));
    const args = ['-m', modelFile(o.model), '-f', wav, '-of', base, '-ojf', '-np', '-pp', '-sns', '-t', String(threads), '-l', o.lang || 'auto'];
    if (MODELS[o.model]?.dtw) args.push('-dtw', MODELS[o.model].dtw);
    const listen = (a) => new Promise((resolve) => {
      const p = spawn(cli, a, { cwd: path.dirname(cli), windowsHide: true });
      current = p;
      let err = '';
      const read = (c) => {
        const s = String(c); err = (err + s).slice(-4000);
        const pc = /progress\s*=\s*(\d+)%/g; let mm, last = null;
        while ((mm = pc.exec(s))) last = Number(mm[1]);
        if (last !== null) tell({ stage: 'Listening…', got: last, total: 100 });
      };
      p.stdout.on('data', read); p.stderr.on('data', read);
      p.on('error', (e) => { err += e.message; resolve({ c: -1, err }); });
      p.on('close', (c) => resolve({ c, err }));
    }).finally(() => { current = null; });
    tell({ stage: 'Listening…', got: 0, total: 100 });
    let code = await listen(args);
    // word times by DTW are better but newer; if that run fails, hear it again without
    if (code.c !== 0 && code.c !== null && args.includes('-dtw')) code = await listen(args.slice(0, args.indexOf('-dtw')));
    if (code.c !== 0) throw new Error(code.c === null ? 'Stopped.' : `Whisper stopped: ${code.err.trim().split('\n').filter(Boolean).slice(-2).join(' ')}`);
    // whisper-cli escapes only quotes and backslashes: clean any stray control characters before reading
    const txt = fs.readFileSync(base + '.json', 'utf8').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ');
    return JSON.parse(txt);
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
function cancel() { if (current) try { current.kill(); } catch { /* */ } }

/** The page's side: whisper:status, whisper:install, whisper:transcribe (progress arrives as 'whisper:progress'). */
function wire(ipcMain, mayRead) {
  ipcMain.handle('whisper:status', () => status());
  ipcMain.handle('whisper:install', (e, model) => install(model, (p) => { if (!e.sender.isDestroyed()) e.sender.send('whisper:progress', p); }));
  ipcMain.handle('whisper:transcribe', (e, o) => {
    for (const part of o.parts || []) if (!part.tone && !mayRead(part.file)) throw new Error(`Open ${path.basename(part.file)} from the app first.`);
    return transcribe(o, (p) => { if (!e.sender.isDestroyed()) e.sender.send('whisper:progress', p); });
  });
  ipcMain.handle('whisper:cancel', () => cancel());
  ipcMain.handle('whisper:openFolder', () => { fs.mkdirSync(dir(), { recursive: true }); return require('electron').shell.openPath(dir()); });
}

module.exports = { wire, cancel, MODELS, pickBuilds };
