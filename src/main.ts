// MolkeFKIC Studio: starts every tab and switches between them. The CAPTION console lives in src/caption/console.ts.
import { logTab, problemCount, onProblemCount } from './log';   // first: the log watches for problems before any tab starts
import { caption } from './caption/console';
import { startHelp } from './help/window';
import { startLanding, startsOnLanding } from './start/ui';
import { startPaint } from './paint/app';
import { startChain } from './chain/ui';
import { startAudio } from './audio/ui';
import { startMusic } from './music/ui';
import { setTabSwitcher } from './audio/inbox';
import { startTabBar } from './ui/tabs';
import { startPrintLab } from './print/ui';
import { startDve } from './dve/ui';
import { offerToDve } from './dve/sources';
import { startCamcorder } from './camcorder/ui';
import { startFileManager, setTabStarter } from './files';
import { startSettings } from './ui/theme';
import { startLayout } from './ui/layout';
import { startEdit } from './edit/ui';
import { startHome } from './home/ui';
import { startTexture } from './texture/ui';
import { installGlx } from './dve/glx';

installGlx(); // DVE Modern extras used in EDIT clips are drawn by the graphics card

const settings = caption.settings; // PAL LOOK is kept with the caption settings (shared with PAINT)
// ---------- the tabs ----------
// Speed (4 Dec 2026): a tab is started the first time it is needed (opened, or asked for by another tab), and the
// ones not yet opened are started one at a time while the app is idle, so the first tab shows sooner and by the time
// you click another one it is usually ready. Each tab still starts exactly as before.
function lazy<T>(make: () => T) { let v: T | undefined; return { get: (): T => (v ??= make()), started: () => v !== undefined }; }
const paintRoot = document.getElementById('paint')!;
const paintT = lazy(() => startPaint(paintRoot, document.getElementById('phelp')!, () => settings.pal, document.getElementById('pconsole')!));
const chainRoot = document.getElementById('chain')!;
const chainT = lazy(() => startChain(chainRoot));
const editRoot = document.getElementById('edit')!;
const editT = lazy(() => startEdit(editRoot, chainT.get().editHost(setMode)));
const audioRoot = document.getElementById('audio')!;
const audioT = lazy(() => startAudio(audioRoot));
const musicRoot = document.getElementById('music')!;
const musicT = lazy(() => startMusic(musicRoot));
const dveRoot = document.getElementById('dve')!;
const dveT = lazy(() => startDve(dveRoot));
// The DVE can take the CAPTION page (key colour see-through) or the PAINT picture as its A or B picture.
offerToDve({ id: 'caption', label: 'CAPTION page', get: caption.dvePicture });
offerToDve({ id: 'paint', label: 'PAINT picture', get: () => { const im = new ImageData(720, 576); paintT.get().test.store.toRGBA(im.data, true); return { data: im.data, width: 720, height: 576 }; } });
const homeRoot = document.getElementById('home')!;
const textureRoot = document.getElementById('texture')!;
const textureT = lazy(() => startTexture(textureRoot));
const homeT = lazy(() => startHome(homeRoot, { toChain: (title, rgb) => { setMode('chain'); chainT.get().custom(title, rgb); } }));
const printRoot = document.getElementById('print')!;
const printT = lazy(() => startPrintLab(printRoot));
const camRoot = document.getElementById('camcorder')!;
const camT = lazy(() => startCamcorder(camRoot));
/** the idle start-up, in the order the tabs always started in */
const warmUp = [paintT, chainT, editT, audioT, musicT, dveT, textureT, homeT, printT, camT];
const palBtn = document.getElementById('pal-toggle')!;
const startRoot = document.getElementById('start')!;
let landing: { refresh(): void } | null = null;
type Mode = 'start' | 'caption' | 'paint' | 'chain' | 'edit' | 'audio' | 'music' | 'print' | 'home' | 'dve' | 'camcorder' | 'texture';
function setMode(m: string) {
  if (m !== 'start' && m !== 'caption' && m !== 'paint' && m !== 'chain' && m !== 'edit' && m !== 'audio' && m !== 'music' && m !== 'print' && m !== 'home' && m !== 'dve' && m !== 'camcorder' && m !== 'texture') m = 'caption';
  startRoot.hidden = m !== 'start';
  document.getElementById('app')!.hidden = m !== 'caption';
  paintRoot.hidden = m !== 'paint';
  chainRoot.hidden = m !== 'chain';
  editRoot.hidden = m !== 'edit';
  audioRoot.hidden = m !== 'audio';
  musicRoot.hidden = m !== 'music';
  if (m !== 'music' && musicT.started()) musicT.get().stop();
  if (m !== 'audio' && audioT.started()) audioT.get().stop();
  homeRoot.hidden = m !== 'home';
  textureRoot.hidden = m !== 'texture';
  dveRoot.hidden = m !== 'dve';
  printRoot.hidden = m !== 'print';
  camRoot.hidden = m !== 'camcorder';
  palBtn.hidden = m === 'start' || m === 'chain' || m === 'edit' || m === 'audio' || m === 'music' || m === 'print' || m === 'home' || m === 'camcorder' || m === 'dve' || m === 'texture'; // the TV Chain is the real PAL path; the quick PAL LOOK doesn't apply there
  tabBar?.sync(m);
  if (m !== 'start') try { localStorage.setItem('fkic.mode', m); } catch { /* */ }
  curMode = m; logTab(m === 'audio' ? 'sound' : m === 'chain' ? 'tv chain' : m === 'print' ? 'print lab' : m === 'home' ? 'computer' : m === 'start' ? 'start' : m); caption.setMode(m); help.tabChanged(m === 'start' ? 'both' : m as Exclude<Mode, 'start'>);
  if (m === 'start') landing?.refresh(); else if (m === 'caption') caption.focus(); else if (m === 'paint') paintT.get().refresh(); else if (m === 'edit') editT.get().refresh(); else if (m === 'audio') audioT.get().refresh(); else if (m === 'music') musicT.get().refresh(); else if (m === 'print') printT.get().refresh(); else if (m === 'home') homeT.get().refresh(); else if (m === 'dve') dveT.get().refresh(); else if (m === 'camcorder') camT.get().refresh(); else if (m === 'texture') textureT.get().refresh(); else chainT.get().refresh();
}
let tabBar: { sync(mode: string): void } | null = null;
tabBar = startTabBar(document.getElementById('groups')!, document.getElementById('tabstrip')!, setMode);
(window as unknown as { fkicGo: typeof setMode }).fkicGo = setMode; // the test robots switch tabs through this (the tab strip shows only one group at a time)
palBtn.classList.toggle('on', settings.pal);
palBtn.addEventListener('click', () => { settings.pal = !settings.pal; caption.saveSettings(); palBtn.classList.toggle('on', settings.pal); caption.draw(); if (paintT.started()) paintT.get().refresh(); });
// ---------- HELP: the manual window (F1), a folder per tab, can go in its own window (src/help/window.ts) ----------
let curMode = 'caption';
const help = startHelp(document.getElementById('help-toggle')!, () => (curMode === 'start' ? 'both' : curMode as Exclude<Mode, 'start'>));
// ---------- SETTINGS (interface colours) and the shared layout kit (splitters, folding boxes) ----------
const settingsBox = startSettings(document.getElementById('settings-toggle')!, document.getElementById('settings-panel')!);
// ---------- LOG: problems this session (a red count), opens SETTINGS > Logs and problems (src/log.ts, docs/app/logs-and-problem-warnings.md) ----------
const logBtn = document.getElementById('log-toggle')!;
logBtn.addEventListener('click', (e) => { e.stopPropagation(); settingsBox.show(true, 'logs'); });
onProblemCount(() => { const n = problemCount(); logBtn.textContent = n ? `LOG ⚠${n}` : 'LOG'; logBtn.classList.toggle('alarm', n > 0); });
startLayout();
// ---------- FILE menu (recent files, project folder, output folder) ----------
const fileManager = startFileManager(document.getElementById('files-toggle')!, document.getElementById('files-panel')!, setMode);
// ---------- START: the landing page (src/start/ui.ts) ----------
landing = startLanding(startRoot, setMode, fileManager, help, () => setTimeout(() => settingsBox.show(true), 0));
let startMode = 'caption';
try { startMode = localStorage.getItem('fkic.mode') || 'caption'; } catch { /* */ }
if (startsOnLanding()) startMode = 'start';
setMode(startMode);
setTabSwitcher(setMode);
// the test hooks (npm test scripts drive the tabs through these): asking for one starts its tab
for (const [name, t] of [['fkicPaint', paintT], ['fkicChain', chainT], ['fkicEdit', editT], ['fkicAudio', audioT], ['fkicMusic', musicT], ['fkicHome', homeT],
  ['fkicTexture', textureT], ['fkicDve', dveT], ['fkicPrint', printT], ['fkicCamcorder', camT]] as const)
  Object.defineProperty(window, name, { configurable: true, get: () => (t.get() as { test: unknown }).test });
// start the other tabs, one per idle moment
const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 2000 }) : setTimeout(f, 50));
let allStarted: () => void = () => {};
const warmNext = () => { const t = warmUp.find((x) => !x.started()); if (t) { t.get(); idle(warmNext); } else allStarted(); };
setTabStarter(() => { for (const t of warmUp) t.get(); }, new Promise<void>((ok) => { allStarted = ok; }));
idle(warmNext);
