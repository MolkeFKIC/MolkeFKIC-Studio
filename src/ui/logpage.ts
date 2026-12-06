// SETTINGS > Logs and problems (4 Dec 2026): save the log for Claude, see what the app wrote, and two switches.
// The LOG button in the top bar opens this page. See docs/app/logs-and-problem-warnings.md and src/log.ts.
import { logSettings, storeLogSettings, saveLog, copyWholeLog, recentLines, logBridge, problemCount } from '../log';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = String(v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v as EventListener);
    else (n as unknown as Record<string, unknown>)[k] = v;
  }
  n.append(...kids);
  return n;
}

export function logsPage(): HTMLElement {
  const page = el('div', { class: 'logs-page' });
  const say = el('div', { class: 'small set-say' });
  const n = problemCount();

  // ---------- something went wrong ----------
  const sendBox = el('fieldset', {}, el('legend', {}, 'Something went wrong?'),
    el('p', { class: 'small' }, n ? `${n} problem${n === 1 ? '' : 's'} so far this session.` : 'No problems so far this session.'),
    el('p', { class: 'small' }, logBridge
      ? '"Save log for Claude" saves this session\'s log and the one before it as one text file (on your Desktop unless you pick somewhere else). Drag that file into your message to Claude and say what you were doing.'
      : 'In a browser the log is kept only while the page is open. "Save log for Claude" downloads it as a text file.'),
    el('div', { class: 'keys two' },
      el('button', { class: 'key red', title: 'Save the log as a text file to send to Claude', onclick: async () => { say.textContent = await saveLog(); } }, 'Save log for Claude…'),
      el('button', { class: 'key', title: 'Copy the log, to paste straight into a message', onclick: async () => { say.textContent = (await copyWholeLog()) ? 'Copied. Paste it into your message to Claude.' : 'Couldn\'t copy.'; } }, 'Copy log'),
      ...(logBridge ? [el('button', { class: 'key', title: 'Open the folder the logs are kept in (the newest 20 sessions)', onclick: () => { void logBridge?.openFolder(); } }, 'Open logs folder')] : [])),
    say);

  // ---------- switches ----------
  const tick = (key: keyof typeof logSettings, label: string, help: string) => {
    const box = el('input', { type: 'checkbox', checked: logSettings[key] }) as HTMLInputElement;
    box.onchange = () => { logSettings[key] = box.checked; storeLogSettings(); };
    return el('label', { class: 'set-tick', title: help }, box, ' ', label);
  };
  const setBox = el('fieldset', {}, el('legend', {}, 'Switches'),
    el('div', { class: 'set-ticks col' },
      tick('popups', 'Pop up a warning when a tab reports a problem', 'Off: a tab\'s problems show only in its own status line (they are still written to the log). Crashes, stuck exports and errors always pop up.'),
      tick('clicks', 'Write the buttons I press and settings I change in the log', 'So the log shows the steps that led to a problem. What you type (captions, names) is never written.')),
    el('p', { class: 'small' }, 'The log never holds your Windows user name, the computer\'s name or email addresses; your home folder is written as ~. Nothing is sent anywhere: it stays on this computer until you send a copy yourself.'));

  // ---------- what the log says ----------
  const view = el('pre', { class: 'log-view' }, 'Reading…');
  const onlyProblems = el('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
  const fill = async () => {
    const lines = await recentLines();
    const shown = onlyProblems.checked ? lines.filter((l) => / (WARN|ERROR) /.test(l.slice(0, 40)) || /^=== |^Started|^App|^System|^Engine|^Graphics/.test(l)) : lines;
    view.textContent = shown.slice(-200).join('\n') || 'Nothing yet.';
    view.scrollTop = view.scrollHeight;
  };
  onlyProblems.onchange = fill;
  const viewBox = el('fieldset', {}, el('legend', {}, 'The log so far'),
    el('div', { class: 'set-ticks' }, el('label', {}, onlyProblems, ' Problems only'), el('button', { class: 'key', onclick: fill }, 'Refresh')),
    view);
  void fill();
  page.append(sendBox, setBox, viewBox);
  return page;
}
