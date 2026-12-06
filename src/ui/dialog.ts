// Shared in-app dialogs in the Windows 98 style (4 Dec 2026). Electron has no window.prompt(), so any tab that needs to
// ask for a word or a choice uses these. Each returns a promise: the answer, or null when cancelled (Esc, Cancel, or a
// click outside the box). Styles: `.ui-dlg*` in src/style.css.

type Kid = Node | string;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = String(v);
    else if (k.startsWith('on')) (n as unknown as Record<string, unknown>)[k] = v;
    else n.setAttribute(k, String(v));
  }
  n.append(...kids);
  return n;
}

/** Puts a dialog box over the app. `body` builds the inside and gets `close`; Esc and a click outside cancel. */
export function openDialog<T>(title: string, body: (close: (v: T | null) => void) => Kid[], wide = false): Promise<T | null> {
  return new Promise((res) => {
    let done = false;
    const close = (v: T | null) => {
      if (done) return; done = true;
      back.remove(); document.removeEventListener('keydown', esc, true); res(v);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); } };
    const back = el('div', { class: 'ui-dlg-back' },
      el('div', { class: `ui-dlg${wide ? ' wide' : ''}`, role: 'dialog', 'aria-label': title }, el('div', { class: 'ui-dlg-title' }, title), ...body(close)));
    back.onclick = (e) => { if (e.target === back) close(null); };
    document.addEventListener('keydown', esc, true);
    document.body.append(back);
  });
}

/** Pick one of a few choices. `opts` is [value, label]; null = cancelled. */
export function askChoice(title: string, text: string, opts: [string, string][]): Promise<string | null> {
  return openDialog<string>(title, (close) => [
    el('div', { class: 'hint' }, text),
    el('div', { class: 'ui-dlg-opts' }, ...opts.map(([v, label]) => el('button', { class: 'key', onclick: () => close(v) }, label))),
    el('div', { class: 'keys two' }, el('button', { class: 'key dark', onclick: () => close(null) }, 'Cancel'))]);
}

/** Type a line of text (the replacement for window.prompt). Enter = OK. Returns the text, or null when cancelled. */
export function askText(title: string, text: string, value = ''): Promise<string | null> {
  const box = el('input', { type: 'text', class: 'ui-dlg-text', value, spellcheck: 'false' });
  const p = openDialog<string>(title, (close) => {
    box.onkeydown = (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); close(box.value); } };
    return [el('label', { class: 'hint' }, text), box,
      el('div', { class: 'keys two' },
        el('button', { class: 'key', onclick: () => close(box.value) }, 'OK'),
        el('button', { class: 'key dark', onclick: () => close(null) }, 'Cancel'))];
  });
  box.focus(); box.select();
  return p;
}
