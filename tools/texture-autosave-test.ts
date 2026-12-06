// Autosave test, with short real timers (40 ms delay). Run with esbuild + node until T14 adds an npm script.
import { createAutosave } from '../src/texture/autosave';

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function rig(opts: { busy?: () => boolean; failWrite?: boolean; armed?: boolean } = {}) {
  const log = { writes: [] as string[], said: [] as string[] };
  let text = 'v1';
  const a = createAutosave({
    snapshot: () => text,
    write: async (t) => { if (opts.failWrite) throw new Error('full'); log.writes.push(t); },
    busy: opts.busy ?? (() => false),
    say: (m) => { log.said.push(m); },
  }, 40, 10);
  if (opts.armed !== false) a.arm();
  return { a, log, set: (t: string) => { text = t; } };
}

(async () => {
  // a change saves after the delay, once, with the latest text
  { const r = rig(); r.a.touch(); r.set('v2'); r.a.touch(); ok(r.log.writes.length === 0, 'nothing written before the delay'); await wait(90); ok(r.log.writes.join() === 'v2', 'one write with the latest set'); ok(!r.a.dirty, 'clean after save'); }
  // closing inside the delay still saves
  { const r = rig(); r.a.touch(); r.set('v3'); await r.a.flush(); ok(r.log.writes.join() === 'v3', 'flush saves at once'); await wait(90); ok(r.log.writes.length === 1, 'the pending timer does not save again'); }
  // nothing changed, nothing written
  { const r = rig(); await r.a.flush(); ok(r.log.writes.length === 0, 'flush with no change writes nothing'); }
  // a stroke in progress holds the save until the pen lifts
  { let down = true; const r = rig({ busy: () => down }); r.a.touch(); await wait(100); ok(r.log.writes.length === 0, 'no save during a stroke'); down = false; await wait(40); ok(r.log.writes.length === 1, 'saves after the stroke'); }
  // a failed write says so and stays dirty so the next save retries
  { const r = rig({ failWrite: true }); r.a.touch(); await wait(90); ok(r.log.said.length === 1 && r.a.dirty, 'failure reported and kept dirty'); }
  // before arm, nothing is saved: the blank start-up set must not cover the stored work
  { const r = rig({ armed: false }); r.a.touch(); await r.a.flush(); await wait(90); ok(r.log.writes.length === 0 && !r.a.dirty, 'nothing saved before arm'); r.a.arm(); r.a.touch(); await wait(90); ok(r.log.writes.length === 1, 'saves after arm'); }
  // two flushes in a row write once
  { const r = rig(); r.a.touch(); await Promise.all([r.a.flush(), r.a.flush()]); ok(r.log.writes.length === 1, 'double flush writes once'); }

  console.log(`texture-autosave: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
