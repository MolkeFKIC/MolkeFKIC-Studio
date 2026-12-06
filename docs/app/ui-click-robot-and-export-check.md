# UI robot and export check

Two Playwright tools that prove every control works and every export writes a real file. They only press buttons, so
the emulation output is untouched.

## Samples (both tools need them)

`sh tools/ui-robot-samples.sh /tmp/samples` makes a picture, a sound and a short video (needs FFmpeg). Pass the folder
as `ROBOT_SAMPLES=/tmp/samples`; whenever a button asks for a file, the tools give it the matching sample.

## UI robot: `tools/ui-robot.cjs`

Presses every button, tick box, drop-down choice and slider end, and types empty, huge and odd values into every
box, tab by tab, in four passes: **fresh** (empty project, file windows cancelled), **again** (samples loaded),
**undo** (after Ctrl+Z x5), **playing** (after the tab's Play). Extra targets: `menus`, `settings`, `files`, `help`.

```
ROBOT_SAMPLES=/tmp/samples node tools/ui-robot.cjs http://localhost:5173/ paint,edit report.json   # browser
ROBOT_SAMPLES=/tmp/samples xvfb-run -a node tools/ui-robot.cjs electron paint,edit report.json      # desktop app (after npm run build)
```

When a button opens a question box (`.ui-dlg`), the robot answers it once with its first button, so the code after the answer runs too.

Done when every tab in the report shows 0 errors and 0 hangs. Each error names the pass and control that caused it.
Point it at `vite preview` while you edit source: `npm run dev` reloads the page on every save and breaks the run.

## Export check: `tools/export-check.cjs`

In the desktop app, loads a sample into each tab, then presses each export, save and send button in turn (on every
menu page, e.g. PAINT's PAINTING ... LIBRARY) and waits until it finishes: no Stop button, no progress message, files
no longer growing. Save windows answer with a file in a scratch folder.

```
ROBOT_SAMPLES=/tmp/samples xvfb-run -a node tools/export-check.cjs chain,edit report.json
```

Done when every export button lists at least one file of non-zero size and `errors` is empty. `stuck` lists buttons it
gave up on after 4 minutes with nothing growing (a player or loop that never stops). `ONLY='^Export video'` checks just
matching labels; `DEBUG=1` prints each press. Cloud runs encode video on the processor: allow an hour for TV CHAIN.
