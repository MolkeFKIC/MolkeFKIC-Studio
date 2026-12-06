# Logs and problem warnings (4 Dec 2026)

MolkeFKIC (4 Dec): "I also want to produce logs and give error warnings. There needs to be more ability to debug the app
if something goes wrong." Before this, a failure could be silent (the camcorder export once hung with no message).
None of this touches a picture or a sound: `npm run test:golden` stays bit-identical.

## What MolkeFKIC sees

- **Warning boxes** (bottom right, red title bar): what went wrong in plain words, "Technical details" to fold out,
  **Save log for Claude…**, **Copy** and **OK**. The same problem twice shows once with a count; at most four at a
  time. A tab's own status-line problem closes after 15 s (hover keeps it); anything worse stays until closed.
- **LOG** button in the top bar: turns red with the number of problems this session. Opens SETTINGS > **Logs and
  problems**: Save log for Claude…, Copy log, Open logs folder, two switches, and the log so far (problems only, or
  everything).
- **After a crash**: the next start says the last session didn't close normally. If the page itself crashes, a
  Windows box offers Reload the app / Save log for Claude… / Quit.

## Where the log goes

Desktop app: one file per session, `studio-<date>_<time>.log` in `%APPDATA%\MolkeFKIC Studio\logs` (the newest 20
are kept; a session's file stops at 20 MB). "Save log for Claude…" writes `MolkeFKIC-log-<date>.txt` (Desktop by
default) holding this session and the one before. In a browser the log lives in memory and Save downloads it.

## What is written

| Level | What |
|---|---|
| header | app version, Windows version, processor, memory, Electron/Chromium, graphics features that are off |
| INFO | tabs opened, FFmpeg version and working H.264 encoders, every export started/finished/cancelled (file name, size, frames, FFmpeg's output settings), sound mixes |
| WARN | a tab's red status line, failed desktop calls (any `ipcMain.handle`), FFmpeg errors with the command it was given, page console warnings, the page busy for more than 3 s |
| ERROR | uncaught errors and failures, a background engine (worker) crashing, an export with no new frame for 2 min, a desktop call waiting more than 2 min, window frozen, page crashed, helper processes gone |
| DEBUG | buttons pressed, settings changed (ticks, lists, sliders, colours), ordinary status lines (at most one a second per tab, the last always kept) |

**Privacy.** Before anything is written, the Windows user name becomes `<user>`, the computer's name `<pc>`, email
addresses `<email>`, and the home folder `~` (`electron/logs.cjs` `scrub`). Text typed into boxes (captions, names)
is never logged. File names are kept: they help find the problem. Nothing is sent anywhere.

## Code

| File | Job |
|---|---|
| `electron/logs.cjs` | the log file, privacy scrub, rotation, crash-last-time check, watching every `ipcMain.handle` (failures, calls stuck > 120 s, except dialogs, Whisper, mixes and finishing), window freeze / crash, console warnings, the saved report |
| `electron/media.cjs` | `setLog`: FFmpeg jobs and errors; the stalled-export watchdog (no frame for 120 s) |
| `electron/main.cjs`, `preload.cjs` | wiring; `fkic.log` bridge (`write`, `info`, `recent`, `save`, `copy`, `openFolder`, `onProblem`) |
| `src/log.ts` | the page's log, `tabStatus()` (every tab's status line goes through it), warning boxes, global error catchers, the watched `Worker`, button/setting breadcrumbs. Imported first in `src/main.ts` |
| `src/ui/logpage.ts` | SETTINGS > Logs and problems |

**New tabs:** set the status line with `tabStatus(statusEl, 'TAB NAME', msg, warn)`; pass `warn = true` for a real
problem. Use `log.info/warn/error(area, msg)` for anything worth knowing later. Use `showProblem()` for a failure
that has no status line. Don't log text the person typed.

Settings: `fkic.log` in localStorage (`popups`, `clicks`).
