// Shared undo / redo with a History list (MolkeFKIC, 3 Dec 2026: one History for PAINT, EDIT and CAPTION).
// A tab says how to take a snapshot of its work and how to put one back; this keeps the steps, names them in
// plain words, and draws the History list (click a step to go back to just before it; undone steps stay below,
// greyed, until something new is done). App comfort only: it never touches what a tab exports.

export interface Step { label: string }
export interface HistoryOptions<S extends Step> {
  /** a snapshot of the tab's work now, named `label` */
  take: (label: string) => S;
  /** put a snapshot back */
  put: (s: S) => void;
  /** how many steps to keep */
  depth: () => number;
  /** say something on the tab's message line */
  say?: (m: string) => void;
}

export class History<S extends Step> {
  undo: S[] = [];
  redo: S[] = [];
  private lastAt = 0;
  constructor(private o: HistoryOptions<S>) {}
  /** Remember the work as it is now, before a change called `label`. */
  push(label: string) {
    this.undo.push(this.o.take(label));
    if (this.undo.length > this.o.depth()) this.undo.shift();
    this.redo.length = 0;
  }
  /** One step for a run of the same change (dragging a slider, tapping − / +, arrow keys): within `ms` it joins the last. */
  once(label: string, ms = 1500) {
    const now = performance.now();
    if (!(this.undo.length && this.undo[this.undo.length - 1].label === label && now - this.lastAt < ms)) this.push(label);
    this.lastAt = now;
  }
  /** Forget the last step (a press that changed nothing). */
  drop() { this.undo.pop(); }
  back(): boolean {
    const u = this.undo.pop();
    if (!u) { this.o.say?.('Nothing to undo.'); return false; }
    this.redo.push(this.o.take(u.label)); this.o.put(u);
    this.o.say?.(`Undone: ${u.label} (${this.undo.length} more to undo, ${this.redo.length} to redo).`);
    return true;
  }
  forward(): boolean {
    const r = this.redo.pop();
    if (!r) { this.o.say?.('Nothing to redo.'); return false; }
    this.undo.push(this.o.take(r.label)); this.o.put(r);
    this.o.say?.(`Redone: ${r.label} (${this.redo.length} more to redo).`);
    return true;
  }
  clear() { this.undo.length = 0; this.redo.length = 0; }
  /** Take the steps out (to keep them with an animation frame or a clip) and start empty. */
  stash(): { u: S[]; r: S[] } { return { u: this.undo.splice(0), r: this.redo.splice(0) }; }
  /** Put stashed steps back. */
  unstash(h: { u: S[]; r: S[] } | undefined) { if (h) { this.undo.push(...h.u); this.redo.push(...h.r); } }
}

/** The History list. `fill` brings it up to date in place (call it every frame or after a change: it only redraws
 *  when the steps changed, so a slider being dragged elsewhere keeps working). `changed` is called after a click. */
export function historyList<S extends Step>(h: History<S>, o: {
  changed?: () => void;
  foot?: () => string;
  hint?: (n: HTMLElement, help: string) => HTMLElement;
}) {
  const hint = o.hint ?? ((n: HTMLElement, help: string) => { n.title = help; return n; });
  const list = document.createElement('div'); list.className = 'ui-history';
  const foot = document.createElement('div'); foot.className = 'small';
  const btn = (cls: string, text: string, act: () => void) => {
    const b = document.createElement('button'); b.className = cls; b.textContent = text; b.onclick = act; return b;
  };
  let shown = '';
  const fill = () => {
    const key = h.undo.map((u) => u.label).join('\n') + '|' + h.redo.map((u) => u.label).join('\n') + '|' + (o.foot?.() ?? '');
    if (key === shown) return; shown = key;
    const rows: Node[] = [];
    h.undo.forEach((u, i) => rows.push(hint(btn('ui-hist', u.label, () => { for (let n = h.undo.length - i; n > 0; n--) h.back(); o.changed?.(); }), 'click to go back to just before this step.')));
    const now = document.createElement('div'); now.className = 'ui-hist now'; now.textContent = '▶ now'; rows.push(now);
    [...h.redo].reverse().forEach((r, i) => rows.push(hint(btn('ui-hist ahead', r.label, () => { for (let n = i + 1; n > 0; n--) h.forward(); o.changed?.(); }), 'undone: click to bring it (and the steps above it) back.')));
    list.replaceChildren(...rows);
    foot.textContent = o.foot?.() ?? '';
    requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
  };
  fill();
  return { list, foot, fill };
}
