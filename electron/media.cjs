// FFmpeg for the TV Chain: reading videos frame by frame and writing finished videos and image sequences.
// FFmpeg runs as a separate program (the bundled LGPL build in resources/ffmpeg on Windows; whatever `ffmpeg`
// is on the PATH while developing). Pictures travel as raw 16-bit RGB through pipes; nothing goes through a shell.
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const { app } = require('electron');

const exe = (name) => {
  const bundled = path.join(process.resourcesPath || '', 'ffmpeg', process.platform === 'win32' ? `${name}.exe` : name);
  return app.isPackaged && fs.existsSync(bundled) ? bundled : (process.env[name.toUpperCase()] || name);
};

// the app's log (electron/logs.cjs): what FFmpeg was asked to do and what went wrong
let L = null;
const note = (level, msg) => { if (L) L[level]('ffmpeg', msg); };
let onStall = () => {};
/** main.cjs hands over the log, and what to do when an export stops getting frames */
function setLog(log, stall) { L = log; if (stall) onStall = stall; }
const tail = (s, n = 3) => String(s || '').trim().split('\n').slice(-n).join(' ');

function run(name, args, quiet = false) {
  return new Promise((resolve, reject) => {
    execFile(exe(name), args, { maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err && !quiet) note('warn', `${name} failed: ${tail(stderr || err.message, 6)}\n  asked: ${name} ${args.join(' ').slice(0, 1500)}`);
      if (err) reject(new Error((stderr || err.message).toString().trim().split('\n').slice(-3).join(' ')));
      else resolve(stdout.toString());
    });
  });
}

/** Is FFmpeg there, which version, and which video encoders it has. */
async function info() {
  try {
    const v = (await run('ffmpeg', ['-hide_banner', '-version'])).split('\n')[0];
    const enc = await run('ffmpeg', ['-hide_banner', '-encoders']);
    let encoders = enc.split('\n').map((l) => l.trim().split(/\s+/)[1]).filter(Boolean);
    // graphics-card and system H.264 encoders are listed even when this PC can't run them: try each once
    const hw = ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_mf', 'libopenh264'].filter((e) => encoders.includes(e));
    for (const e of hw) {
      try { await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=256x256:d=0.2', '-pix_fmt', 'yuv420p', '-c:v', e, '-f', 'null', '-'], true); }
      catch { encoders = encoders.filter((x) => x !== e); }
    }
    note('info', `${v}; H.264 encoders that work here: ${['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_mf', 'libopenh264', 'libx264'].filter((e) => encoders.includes(e)).join(', ') || 'none'}`);
    return { ok: true, version: v, encoders };
  } catch (e) {
    note('error', `FFmpeg can't be started, so video import and export won't work: ${e.message || e}`);
    return { ok: false, version: '', encoders: [], error: String(e.message || e) };
  }
}

const rate = (s) => { if (!s) return 0; const [a, b] = String(s).split('/').map(Number); return b ? a / b : a; };

/** What's in a video or picture file. */
async function probe(file) {
  const j = JSON.parse(await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]));
  const v = (j.streams || []).find((s) => s.codec_type === 'video');
  const a = (j.streams || []).find((s) => s.codec_type === 'audio');
  if (!v) throw new Error('No picture found in that file.');
  const fps = rate(v.avg_frame_rate) || rate(v.r_frame_rate);
  const sar = v.sample_aspect_ratio && v.sample_aspect_ratio !== '0:1' ? v.sample_aspect_ratio.split(':').map(Number) : [1, 1];
  const duration = Number(v.duration || (j.format && j.format.duration) || 0);
  return {
    file, width: v.width, height: v.height, sar: sar[0] / sar[1] || 1, fps, duration,
    frames: Number(v.nb_frames) || Math.round(duration * fps) || 1,
    fieldOrder: v.field_order || 'unknown', codec: v.codec_name, pixFmt: v.pix_fmt,
    transfer: v.color_transfer || 'unknown', primaries: v.color_primaries || 'unknown', range: v.color_range || 'unknown',
    audio: !!a, audioCodec: a ? a.codec_name : null, sampleRate: a ? Number(a.sample_rate) || 48000 : 48000, still: (j.format && /image2|png_pipe|jpeg_pipe|tiff_pipe|exr_pipe/.test(j.format.format_name)) || false,
  };
}

let nextId = 1;
const decoders = new Map();
const encoders = new Map();

/** Start reading frames: raw 16-bit RGB (rgb48le) of width x height, after the filter chain `vf`. */
function decodeOpen(opts) {
  const { file, start = 0, duration = 0, vf, width, height } = opts;
  const args = ['-v', 'error', '-nostdin'];
  if (start > 0) args.push('-ss', String(start));
  args.push('-i', file);
  if (duration > 0) args.push('-t', String(duration));
  args.push('-an', '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgb48le', 'pipe:1');
  const p = spawn(exe('ffmpeg'), args, { windowsHide: true });
  const size = width * height * 6;
  const d = { p, size, chunks: [], have: 0, ended: false, waiters: [], err: '', frames: 0 };
  note('debug', `read ${path.basename(file)} from ${start} s, ${width}x${height}`);
  p.stdout.on('data', (c) => {
    d.chunks.push(c); d.have += c.length;
    if (d.have > size * 4) p.stdout.pause(); // hold at most a few frames
    flush(d);
  });
  p.stderr.on('data', (c) => { d.err = (d.err + c).slice(-2000); });
  p.on('close', (code) => { d.ended = true; if (code && !d.killed) note('warn', `reading ${path.basename(file)} stopped (code ${code}) after ${d.frames} frames: ${tail(d.err)}`); flush(d); });
  p.on('error', (e) => { d.err = String(e.message); d.ended = true; note('error', `couldn't start FFmpeg to read ${path.basename(file)}: ${e.message}`); flush(d); });
  const id = nextId++;
  decoders.set(id, d);
  return id;
}
function take(d) {
  const buf = Buffer.concat(d.chunks); const frame = buf.subarray(0, d.size);
  const rest = buf.subarray(d.size); d.chunks = rest.length ? [rest] : []; d.have = rest.length;
  if (d.have < d.size * 2 && d.p.stdout.isPaused()) d.p.stdout.resume();
  return new Uint8Array(frame);
}
function flush(d) {
  while (d.waiters.length && (d.have >= d.size || d.ended)) {
    const w = d.waiters.shift();
    if (d.have >= d.size) w.resolve(take(d));
    else if (d.err && d.have === 0 && !d.gotAny) w.reject(new Error(d.err.trim().split('\n').slice(-2).join(' ')));
    else w.resolve(null);
  }
}
function decodeRead(id) {
  const d = decoders.get(id);
  if (!d) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    d.waiters.push({ resolve: (v) => { if (v) { d.gotAny = true; d.frames++; } resolve(v); }, reject });
    if (d.p.stdout.isPaused() && d.have < d.size) d.p.stdout.resume();
    flush(d);
  });
}
function decodeClose(id) {
  const d = decoders.get(id);
  if (d) { d.killed = true; try { d.p.kill(); } catch { /* */ } decoders.delete(id); }
}

/** Start writing: raw frames in (rgb24 or rgb48le) at `fps`, output arguments decided by the app. */
function encodeOpen(opts) {
  const { width, height, fps, pixFmt, audio, outArgs, file } = opts;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const args = ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', pixFmt, '-s', `${width}x${height}`, '-r', String(fps), '-i', 'pipe:0'];
  if (audio) {
    if (audio.start > 0) args.push('-ss', String(audio.start));
    args.push('-i', audio.file);
    if (audio.duration > 0) args.push('-t', String(audio.duration));
    args.push('-map', '0:v', '-map', '1:a?');
    if (audio.af) args.push('-af', audio.af);
  }
  args.push(...outArgs, file);
  const p = spawn(exe('ffmpeg'), args, { windowsHide: true });
  const e = { p, err: '', closed: null, done: null, waits: new Set(), file: path.basename(file), frames: 0, last: Date.now(), stalled: false };
  note('info', `export started: ${e.file}, ${width}x${height} ${pixFmt} at ${fps} fps${audio ? ', with sound from ' + path.basename(audio.file) : ''}; output settings: ${(outArgs || []).join(' ')}`);
  const stopped = (why) => {
    if (e.done === null) e.done = why;
    for (const f of [...e.waits]) f(e.err.trim().split('\n').slice(-3).join(' ') || why);
    e.waits.clear();
  };
  e.closed = new Promise((resolve) => p.on('close', (code) => { stopped(`FFmpeg stopped (code ${code}).`); resolve(code); }));
  p.stderr.on('data', (c) => { e.err = (e.err + c).slice(-4000); });
  p.on('error', (er) => { e.err = String(er.message); note('error', `couldn't start FFmpeg for ${e.file}: ${er.message}`); });
  p.stdin.on('error', () => { /* FFmpeg quit: 'close' follows with its message and ends any waiting write */ });
  const id = nextId++;
  encoders.set(id, e);
  return id;
}
function encodeWrite(id, data) {
  const e = encoders.get(id);
  if (!e) return Promise.reject(new Error('That export has stopped.'));
  return new Promise((resolve, reject) => {
    e.last = Date.now(); e.frames++;
    if (e.stalled) { e.stalled = false; note('info', `export ${e.file}: frames are arriving again (frame ${e.frames})`); }
    if (e.done !== null || e.p.exitCode !== null) return reject(new Error(e.err.trim().split('\n').slice(-3).join(' ') || e.done || 'FFmpeg stopped.'));
    if (e.p.stdin.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength))) return resolve(true);
    // wait for FFmpeg to take the frame, but stop waiting if FFmpeg quits (a bad setting, a missing encoder):
    // 'drain' never comes from a process that has gone, and the export would hang for ever
    const ok = () => { e.waits.delete(fail); resolve(true); };
    const fail = (msg) => { e.p.stdin.off('drain', ok); reject(new Error(msg)); };
    e.waits.add(fail);
    e.p.stdin.once('drain', ok);
  });
}
async function encodeFinish(id, cancel = false) {
  const e = encoders.get(id);
  if (!e) return { ok: false, error: 'Unknown export.' };
  if (cancel) { try { e.p.kill(); } catch { /* */ } } else e.p.stdin.end();
  const code = await e.closed;
  encoders.delete(id);
  if (cancel) note('info', `export ${e.file} cancelled after ${e.frames} frames`);
  else if (code === 0) note('info', `export ${e.file} finished: ${e.frames} frames`);
  else note('error', `export ${e.file} failed (FFmpeg code ${code}) after ${e.frames} frames: ${tail(e.err, 8)}`);
  return code === 0 || cancel ? { ok: true } : { ok: false, error: e.err.trim().split('\n').slice(-3).join(' ') || `FFmpeg stopped (code ${code}).` };
}

/** One sound track for an edit: every part trimmed, faded, set to its level and placed at its time, mixed (no
 *  normalising: levels add, as on a sound desk), 48 kHz stereo 16-bit WAV exactly `seconds` long.
 *  part: { file, at (s on the programme), from (s into the file), dur (s), gainDb, fadeIn, fadeOut (s), af? } */
function mixAudio(o) {
  const seconds = Math.max(0.04, Number(o.seconds) || 0.04);
  const parts = (o.parts || []).filter((p) => p && (p.file || p.tone) && p.dur > 0);
  const args = ['-v', 'error', '-y', '-f', 'lavfi', '-t', String(seconds), '-i', 'anullsrc=r=48000:cl=stereo'];
  const chains = [];
  const n = (v) => Number(v).toFixed(6);
  parts.forEach((p, i) => {
    const f = [];
    if (p.tone) {
      // line-up tone: a sine at the given frequency and peak level (0-1), made by FFmpeg itself
      args.push('-f', 'lavfi', '-t', n(p.dur), '-i', `aevalsrc=${n(p.tone.amp)}*sin(2*PI*${n(p.tone.hz)}*t):s=48000:c=stereo`);
    } else args.push('-i', p.file);
    if (p.af) f.push(String(p.af).replace(/[;\[\]]/g, ''));     // the rate change of a sped-up film (from the app's own list)
    f.push(`atrim=start=${n(p.from || 0)}:duration=${n(p.dur)}`, 'asetpts=PTS-STARTPTS', 'aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo');
    if (p.gainDb) f.push(`volume=${n(p.gainDb)}dB`);
    // the volume line (EDIT: a clip's own points and the ducking): straight lines in dB between points, flat outside
    const v = Array.isArray(p.vol) ? p.vol.filter((q) => Number.isFinite(q.t) && Number.isFinite(q.db)) : [];
    if (v.length) {
      let e = n(v[v.length - 1].db);
      for (let k = v.length - 2; k >= 0; k--) {
        const a = v[k], b = v[k + 1], d = b.t - a.t;
        if (d > 0) e = `if(lt(t,${n(b.t)}),${n(a.db)}+(${n(b.db - a.db)})*(t-${n(a.t)})/${n(d)},${e})`;
      }
      e = `if(lt(t,${n(v[0].t)}),${n(v[0].db)},${e})`;
      f.push(`volume='pow(10,(${e})/20)':eval=frame`);
    }
    // a crossfade on a join uses the equal-power curve (qsin), so the sound doesn't dip in the middle
    const curve = (c) => (c === 'qsin' ? ':curve=qsin' : '');
    if (p.fadeIn > 0) f.push(`afade=t=in:st=0:d=${n(p.fadeIn)}${curve(p.inCurve)}`);
    if (p.fadeOut > 0) f.push(`afade=t=out:st=${n(Math.max(0, p.dur - p.fadeOut))}:d=${n(p.fadeOut)}${curve(p.outCurve)}`);
    const ms = Math.max(0, Math.round((p.at || 0) * 1000));
    if (ms) f.push(`adelay=${ms}|${ms}`);
    chains.push(`[${i + 1}:a]${f.join(',')}[a${i}]`);
  });
  const ins = ['[0:a]', ...parts.map((_, i) => `[a${i}]`)].join('');
  chains.push(`${ins}amix=inputs=${parts.length + 1}:duration=first:normalize=0:dropout_transition=0,atrim=duration=${n(seconds)}[out]`);
  // an .mp3 (EDIT: "Export sound as MP3") at 320 kbit/s; anything else a 16-bit WAV
  const codec = /\.mp3$/i.test(o.out) ? ['-c:a', 'libmp3lame', '-b:a', '320k'] : ['-c:a', 'pcm_s16le'];
  // (automatic subtitles ask for 16 kHz mono, what Whisper hears; everything else is 48 kHz stereo)
  const ar = o.rate === 16000 ? '16000' : '48000', ac = o.channels === 1 ? '1' : '2';
  args.push('-filter_complex', chains.join(';'), '-map', '[out]', ...codec, '-ar', ar, '-ac', ac, o.out);
  note('info', `sound mix: ${parts.length} parts, ${seconds.toFixed(2)} s, to ${path.basename(o.out)}`);
  return run('ffmpeg', args).then(() => ({ ok: true }), (e) => ({ ok: false, error: String(e.message || e) }));
}

/** A small JPEG preview of a picture, EXR or video (one frame), for the file browser. EXR is linear light, so it
 *  is shown through the sRGB curve. Videos: a frame 1 s in (or the first frame of a short one). */
function thumb(file, width) {
  const w = Math.max(32, Math.min(1024, Math.round(width) || 320));
  const once = (seek) => new Promise((resolve) => {
    const args = ['-v', 'error', '-nostdin'];
    if (/\.exr$/i.test(file)) args.push('-apply_trc', 'iec61966_2_1');
    if (seek) args.push('-ss', String(seek));
    args.push('-i', file, '-frames:v', '1', '-an', '-vf', `scale=${w}:${w}:force_original_aspect_ratio=decrease`, '-q:v', '4', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1');
    const p = spawn(exe('ffmpeg'), args, { windowsHide: true });
    const out = [];
    p.stdout.on('data', (c) => out.push(c));
    p.on('error', () => resolve(null));
    const t = setTimeout(() => { try { p.kill(); } catch { /* */ } }, 15000);
    p.on('close', () => { clearTimeout(t); const b = Buffer.concat(out); resolve(b.length ? b : null); });
  });
  const video = /\.(mp4|mov|m4v|mkv|avi|mts|m2ts|mxf|webm|mpg|mpeg|dv|wmv)$/i.test(file);
  return once(video ? 1 : 0).then((b) => b || (video ? once(0) : null));
}

/** Stop every FFmpeg the app started (page reloaded or app closing), so none is left running in the background.
 *  A cancelled export's half-written file is left for FFmpeg's own clean-up, as with Cancel. */
// an export that has had no new frame for two minutes is probably stuck (the old silent camcorder hang): say so once
const STALL_S = 120;
setInterval(() => {
  for (const e of encoders.values()) {
    if (e.stalled || e.done !== null || Date.now() - e.last < STALL_S * 1000) continue;
    e.stalled = true;
    note('error', `export ${e.file}: no new frame for ${STALL_S} s after ${e.frames} frames (FFmpeg is still running)`);
    onStall(e.file, e.frames);
  }
}, 15000).unref();

function closeAll() {
  if (encoders.size || decoders.size) note('info', `stopping ${encoders.size} export(s) and ${decoders.size} video read(s)`);
  for (const [id, d] of decoders) { try { d.p.kill(); } catch { /* */ } decoders.delete(id); }
  for (const [id, e] of encoders) { try { e.p.kill(); } catch { /* */ } encoders.delete(id); }
}

/** SOUND tab: the sound of any file FFmpeg can read (MP3, MP4 / MOV, FLAC, OGG, AIFF, M4A...) as a 48 kHz stereo
 *  24-bit WAV in memory. */
function decodeAudio(file) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe('ffmpeg'), ['-v', 'error', '-nostdin', '-i', file, '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s24le', '-f', 'wav', 'pipe:1'], { windowsHide: true });
    const out = []; let err = '';
    p.stdout.on('data', (c) => out.push(c));
    p.stderr.on('data', (c) => { err = (err + c).slice(-2000); });
    p.on('error', (e) => reject(e));
    p.on('close', (code) => { const b = Buffer.concat(out); if (code === 0 && b.length > 44) resolve(new Uint8Array(b.buffer, b.byteOffset, b.byteLength)); else reject(new Error(err.trim().split('\n').pop() || 'FFmpeg could not read the sound in that file.')); });
  });
}
/** SOUND / MUSIC tabs: a WAV (bytes) saved as a 320 kbit/s MP3. */
function encodeMp3(o) {
  return new Promise((resolve) => {
    const p = spawn(exe('ffmpeg'), ['-v', 'error', '-y', '-f', 'wav', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '320k', o.out], { windowsHide: true });
    let err = '';
    p.stderr.on('data', (c) => { err = (err + c).slice(-2000); });
    p.on('error', (e) => resolve({ ok: false, error: String(e.message) }));
    p.on('close', (code) => { if (code !== 0) note('warn', `MP3 ${path.basename(o.out)} failed (code ${code}): ${tail(err)}`); resolve(code === 0 ? { ok: true } : { ok: false, error: err.trim().split('\n').pop() || `FFmpeg stopped (code ${code}).` }); });
    p.stdin.on('error', () => { /* reported at close */ });
    p.stdin.end(Buffer.from(o.wav.buffer, o.wav.byteOffset, o.wav.byteLength));
  });
}

module.exports = { setLog, decodeAudio, encodeMp3, mixAudio, thumb, info, probe, decodeOpen, decodeRead, decodeClose, encodeOpen, encodeWrite, encodeFinish, closeAll };
