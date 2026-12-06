// The app's log and its problem warnings (4 Dec 2026). Read docs/app/logs-and-problem-warnings.md first.
//
// - Every tab's status line goes through tabStatus(): the message is written to the log, and a problem (a red
//   status) also pops up a warning box at the bottom right, so a failure is never silent.
// - Errors nobody caught, failed background engines (workers) and stuck exports (spotted by electron/logs.cjs)
//   pop up a warning box too, with "Save log for Claude…".
// - Which tab is open, the buttons pressed and the settings changed are written as short lines, so a log shows the
//   steps that led to a problem. Text you type (captions, names) is never written.
// In the desktop app the lines go to a log file on this computer (electron/logs.cjs); in a browser they are kept in
// memory and "Save log" downloads them. Nothing here changes any picture or sound.
import { bridge as desktop, type LogLevel, type Problem } from './desktop/bridge';

type Level = LogLevel;
interface Line { level: Level; area: string; msg: string; t: number }
const bridge = desktop?.log ?? null;

// ---------- settings (SETTINGS > Logs and problems) ----------
export interface LogSettings { popups: boolean; clicks: boolean }
const KEY = 'fkic.log';
function loadSettings(): LogSettings {
  const d: LogSettings = { popups: true, clicks: true };
  try { return { ...d, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return d; }
}
export const logSettings = loadSettings();
export function storeLogSettings() { try { localStorage.setItem(KEY, JSON.stringify(logSettings)); } catch { /* */ } }

// ---------- writing ----------
const ring: Line[] = [];              // the newest 600 lines, for the browser and the LOG page
let queue: { level: Level; area: string; msg: string; t: number }[] = [];
let flushTimer = 0;
let area = 'app';                     // the open tab
let problems = 0;
const problemListeners = new Set<() => void>();
const fmt = (l: Line) => `${new Date(l.t).toISOString().replace('T', ' ').slice(0, 23)} ${l.level.toUpperCase().padEnd(5)} ${l.area.slice(0, 12).padEnd(12)} ${l.msg}`;

function flush() {
  flushTimer = 0;
  if (!bridge || !queue.length) { queue = []; return; }
  const q = queue; queue = [];
  bridge.write(q).catch(() => { /* the log must never cause a problem itself */ });
}
function write(level: Level, where: string, msg: string) {
  const l: Line = { level, area: where, msg: String(msg).slice(0, 4000), t: Date.now() };
  ring.push(l); if (ring.length > 600) ring.splice(0, ring.length - 600);
  queue.push({ level, area: where, msg: l.msg, t: l.t });
  if (level === 'error') flush();
  else if (!flushTimer) flushTimer = window.setTimeout(flush, 500);
}
export const log = {
  info: (where: string, msg: string) => write('info', where, msg),
  warn: (where: string, msg: string) => write('warn', where, msg),
  error: (where: string, msg: string) => write('error', where, msg),
  debug: (where: string, msg: string) => write('debug', where, msg),
};
const errMsg = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'string' ? e : (() => { try { return JSON.stringify(e); } catch { return String(e); } })());
const errStack = (e: unknown) => (e instanceof Error && e.stack ? e.stack.split('\n').slice(0, 8).join('\n') : '');

/** The tab the person is in (main.ts calls this on every tab change). */
export function logTab(tab: string) {
  const name = tab.toUpperCase();
  if (name !== area) log.info('tab', `opened ${name}`);
  area = name;
}

/** A tab's status line: shows the message, writes it to the log, and pops up a problem (warn = true). */
export function tabStatus(el: HTMLElement, tab: string, msg: string, warn = false) {
  el.textContent = msg; el.classList.toggle('warn', warn);
  if (!msg) return;
  if (warn) {
    log.warn(tab, msg);
    if (logSettings.popups) showProblem({ title: `${tab}: a problem`, text: msg });
  } else quietStatus(tab, msg);
}
// ordinary status lines (progress such as "FRAME 12 OF 40") are written at most once a second per tab; the last one
// always gets written, so "finished" is never lost
const pending = new Map<string, { msg: string; timer: number; last: number }>();
function quietStatus(tab: string, msg: string) {
  const p = pending.get(tab) ?? { msg: '', timer: 0, last: 0 };
  pending.set(tab, p);
  p.msg = msg;
  const now = Date.now();
  if (!p.timer && now - p.last >= 1000) { p.last = now; p.msg = ''; log.debug(tab, msg); return; }
  if (!p.timer) p.timer = window.setTimeout(() => { p.timer = 0; p.last = Date.now(); if (p.msg) log.debug(tab, p.msg); p.msg = ''; }, Math.max(0, 1000 - (now - p.last)));
}

// ---------- the warning boxes ----------
let stack: HTMLElement | null = null;
const open = new Map<string, { box: HTMLElement; count: number; n: HTMLElement }>();
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = String(v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v as EventListener);
    else (n as unknown as Record<string, unknown>)[k] = v;
  }
  n.append(...kids);
  return n;
}
/** Show a warning box (bottom right). The same problem twice shows once, with a count. */
export function showProblem(p: Problem) {
  problems++; problemListeners.forEach((f) => f());
  if (!stack) { stack = h('div', { class: 'problem-stack', role: 'alert' }); document.body.append(stack); }
  const key = p.title + '|' + p.text;
  const had = open.get(key);
  if (had) { had.count++; had.n.textContent = ` (×${had.count})`; return; }
  const n = h('span', { class: 'problem-n' });
  const close = () => { open.delete(key); box.remove(); };
  const say = h('span', { class: 'problem-say' });
  const detail = p.detail ? h('details', {}, h('summary', {}, 'Technical details'), h('pre', {}, p.detail)) : '';
  const box = h('div', { class: 'problem' },
    h('div', { class: 'problem-title' }, h('span', {}, '⚠ ', p.title, n), h('button', { class: 'problem-x', title: 'Close', onclick: close }, '×')),
    h('div', { class: 'problem-body' }, h('p', {}, p.text), detail,
      h('div', { class: 'problem-keys' },
        h('button', { class: 'key', title: 'Save this session\'s log (and the one before) as a text file to send to Claude', onclick: async () => { say.textContent = (await saveLog()) || ''; } }, 'Save log for Claude…'),
        h('button', { class: 'key', title: 'Copy the problem and what led to it, to paste into a message', onclick: async () => { say.textContent = (await copyLog(p)) ? 'Copied.' : 'Couldn\'t copy.'; } }, 'Copy'),
        h('button', { class: 'key', onclick: close }, 'OK')),
      say));
  stack.append(box);
  open.set(key, { box, count: 1, n });
  // keep at most four on screen: the oldest goes
  while (stack.children.length > 4) { const first = stack.firstElementChild as HTMLElement; for (const [k, v] of open) if (v.box === first) open.delete(k); first.remove(); }
  // a tab's own warning (already in its status line) closes by itself; anything worse stays until you close it
  if (!p.sticky) {
    let hover = false;
    box.addEventListener('mouseenter', () => { hover = true; });
    box.addEventListener('mouseleave', () => { hover = false; });
    const tick = () => { if (!box.isConnected) return; if (hover) setTimeout(tick, 2000); else close(); };
    setTimeout(tick, 15000);
  }
}
export const problemCount = () => problems;
export function onProblemCount(fn: () => void) { problemListeners.add(fn); return () => problemListeners.delete(fn); }

// ---------- the copy you send ----------
/** Saves a copy of the log (desktop: a dialog, Desktop by default; browser: a download). Returns what to say. */
export async function saveLog(): Promise<string> {
  flush();
  if (bridge) {
    try { const name = await bridge.save(); return name ? `Saved ${name}. Drag it into your message to Claude.` : ''; }
    catch (e) { return `Couldn't save: ${errMsg(e)}`; }
  }
  const text = ['MolkeFKIC Studio problem report (browser)', `Saved ${new Date().toISOString()}`, navigator.userAgent, '', ...ring.map(fmt)].join('\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: `MolkeFKIC-log-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.txt` }) as HTMLAnchorElement;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'Downloaded the log. Drag it into your message to Claude.';
}
async function copyLog(p?: Problem): Promise<boolean> {
  flush();
  try {
    if (bridge && !p) return await bridge.copy();
    const lines = ring.slice(-60).map(fmt).join('\n');
    await navigator.clipboard.writeText([p ? `Problem: ${p.title}\n${p.text}${p.detail ? '\n' + p.detail : ''}\n` : '', 'What happened before it:', lines].join('\n'));
    return true;
  } catch { return false; }
}
export async function copyWholeLog() { return copyLog(); }
export async function recentLines(): Promise<string[]> {
  flush();
  if (bridge) { try { await new Promise((r) => setTimeout(r, 50)); return await bridge.recent(); } catch { /* */ } }
  return ring.map(fmt);
}
export const logBridge = bridge;

// ---------- start: catch everything that would otherwise be silent ----------
let started = false;
export function startLog() {
  if (started) return; started = true;
  // errors nobody caught
  window.addEventListener('error', (e) => {
    if (!(e instanceof ErrorEvent)) return;    // a picture that didn't load etc. is the tab's business
    const msg = e.message.replace(/^Uncaught /, '');
    const where = e.filename ? `${e.filename.split('/').pop()?.split('?')[0]}:${e.lineno}` : '';
    log.error(area, `Uncaught error: ${msg}${where ? ` (${where})` : ''}${e.error ? '\n' + errStack(e.error) : ''}`);
    showProblem({ title: `${area}: something went wrong`, text: `${msg}. The last thing you did may not have finished. If it keeps happening, save the log and send it to Claude.`, detail: errStack(e.error) || where, sticky: true });
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as { name?: string } | undefined;
    if (r && (r.name === 'AbortError')) { log.debug(area, `stopped: ${errMsg(r)}`); return; }   // a video told to pause while starting, etc.
    log.error(area, `Unhandled failure: ${errMsg(e.reason)}${errStack(e.reason) ? '\n' + errStack(e.reason) : ''}`);
    showProblem({ title: `${area}: something failed`, text: `${errMsg(e.reason)}. The last thing you did may not have finished.`, detail: errStack(e.reason), sticky: true });
  });
  // a background engine (worker) that crashes would leave its job waiting for ever: say so
  const Base = window.Worker;
  if (Base) {
    class WatchedWorker extends Base {
      constructor(url: string | URL, opts?: WorkerOptions) {
        super(url, opts);
        const tab = area;
        this.addEventListener('error', (e) => {
          e.preventDefault();   // reported here once (the tab's own handler, if it has one, still runs)
          const msg = ((e as ErrorEvent).message || 'it stopped without saying why').replace(/^Uncaught /, '');
          log.error(tab, `A background engine stopped: ${msg}`);
          showProblem({ title: `${tab}: a background engine stopped`, text: `${msg}. The job it was doing (a preview or an export) won't finish. Save your work, then try again; if it happens again, save the log and send it to Claude.`, sticky: true });
        });
        this.addEventListener('messageerror', () => log.error(tab, 'A background engine got a message it could not read.'));
      }
    }
    window.Worker = WatchedWorker as typeof Worker;
  }
  // the page too busy to answer for a while (shows where things are slow)
  let lastTick = performance.now();
  setInterval(() => {
    const now = performance.now(), late = now - lastTick - 1000; lastTick = now;
    if (late > 3000 && !document.hidden) log.warn(area, `the page was busy and didn't answer for ${(late / 1000).toFixed(1)} s`);
  }, 1000);
  // the steps that led to a problem: buttons pressed and settings changed (never typed text)
  const label = (el: Element) => {
    const lab = el.closest('label');
    const t = (el.getAttribute('aria-label') || (el.tagName === 'BUTTON' || el.tagName === 'SUMMARY' ? el.textContent : '') || lab?.textContent || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
    return t.slice(0, 60) || el.tagName.toLowerCase();
  };
  document.addEventListener('click', (e) => {
    if (!logSettings.clicks) return;
    const el = (e.target as Element | null)?.closest?.('button, summary, [role=button], a[href]');
    if (el) log.debug(area, `pressed "${label(el)}"`);
  }, true);
  document.addEventListener('change', (e) => {
    if (!logSettings.clicks) return;
    const el = e.target as HTMLInputElement | HTMLSelectElement | null;
    if (!el || !el.tagName) return;
    let v = '';
    if (el instanceof HTMLSelectElement) v = el.selectedOptions[0]?.textContent?.trim() || el.value;
    else if (el.type === 'checkbox' || el.type === 'radio') v = el.checked ? 'on' : 'off';
    else if (el.type === 'range' || el.type === 'number' || el.type === 'color') v = el.value;
    else if (el.type === 'file') v = `${el.files?.length ?? 0} file(s)`;
    else return;   // text boxes: what you type is never logged
    log.debug(area, `set "${label(el)}" to ${v.slice(0, 60)}`);
  }, true);
  // problems found by the desktop side (stuck exports, freezes)
  bridge?.onProblem((p) => showProblem({ ...p, sticky: true }));
  window.addEventListener('beforeunload', flush);
  log.info('app', `page started (${navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? 'browser'}, screen ${screen.width}x${screen.height} at ${devicePixelRatio}x)`);
  // the last session ended badly: offer its log
  bridge?.info().then((i) => {
    if (i.previousCrashed) showProblem({ title: 'Last time the app didn\'t close normally', text: 'It crashed, froze or the computer turned off. If you didn\'t close it yourself, "Save log for Claude" saves that session\'s log too, so the cause can be found.', sticky: true });
  }).catch(() => { /* */ });
}

// starts as soon as the app's page loads it (main.ts imports this first), so it is watching before any tab starts
if (typeof window !== 'undefined' && typeof document !== 'undefined') startLog();
