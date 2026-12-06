// The desktop bridge: everything the page may ask of the Windows side (files, FFmpeg, logs, settings), exactly as
// electron/preload.cjs exposes it on window.fkic. This is the one place its shape is written down; every tab imports
// `bridge` from here. In a plain browser it is null. Tests put a fake on globalThis.fkic before importing (see
// tools/desktop-fake.ts). Saving where the user wants things saved is src/desktop/save.ts.

// ---------- the file manager (FILE menu) ----------
export interface FilesState { recent: { path: string; kind: string; when: string; missing?: boolean }[]; projectFolder: string; outputFolder: string; straightToOutput: boolean }
export interface FolderEntry { name: string; path: string; dir: boolean; size: number; mtime: number; frames?: number; first?: string }
export interface FilesBridge {
  state(): Promise<FilesState>;
  addRecent(file: string, kind: string): Promise<FilesState>;
  forget(file: string): Promise<FilesState>;
  pickProject(): Promise<FilesState>;
  pickOutput(): Promise<FilesState>;
  setStraight(on: boolean): Promise<FilesState>;
  browse(dir: string): Promise<{ dir: string; parent: string; entries: FolderEntry[] }>;
  thumb(file: string, width: number): Promise<string | null>;
}

// ---------- logs ----------
export type LogLevel = 'info' | 'warn' | 'error' | 'debug';
export interface Problem { title: string; text: string; detail?: string; sticky?: boolean }
export interface LogBridge {
  write(lines: { level: LogLevel; area: string; msg: string; t: number }[]): Promise<boolean>;
  info(): Promise<{ folder: string; file: string; previousCrashed: string | null; count: number }>;
  recent(): Promise<string[]>;
  save(): Promise<string | null>;
  copy(): Promise<boolean>;
  openFolder(): Promise<string>;
  onProblem(fn: (p: Problem) => void): () => void;
}

// ---------- SETTINGS > Performance ----------
export interface PerfInfo {
  settings: { gpuHighPerformance: boolean; thumbCacheMB: number };
  system: { threads: number; totalGB: number; freeGB: number; cpu: string };
  gpus: { active: boolean; vendorId: number; deviceId: number; driver: string }[];
  gpuStatus: Record<string, string>;
  folders: { settings: string; thumbs: string };
  thumbs: { bytes: number; count: number };
  chromiumCacheBytes: number;
  running: { gpuHighPerformance: boolean };
}
export interface PerfBridge {
  get(): Promise<PerfInfo>; set(p: Partial<PerfInfo['settings']>): Promise<PerfInfo['settings']>;
  clearThumbs(): Promise<boolean>; clearChromium(): Promise<boolean>; openFolder(w: 'thumbs' | 'settings'): Promise<string>; restart(): Promise<void>;
}

// ---------- media, files and the rest ----------
export interface Probe {
  file: string; width: number; height: number; sar: number; fps: number; duration: number; frames: number;
  fieldOrder: string; codec: string; pixFmt: string; transfer: string; primaries: string; range: string;
  audio: boolean; audioCodec: string | null; sampleRate: number; still: boolean;
}
export interface WhisperStatus { cli: boolean; build: string; models: string[]; sizes: Record<string, number>; folder: string }
export interface Bridge {
  isApp: true;
  pathOf(f: File): string;
  mediaInfo(): Promise<{ ok: boolean; version: string; encoders: string[]; error?: string }>;
  probe(file: string): Promise<Probe>;
  decodeOpen(o: { file: string; start?: number; duration?: number; vf: string; width: number; height: number }): Promise<number>;
  decodeRead(id: number): Promise<Uint8Array | null>;
  decodeClose(id: number): Promise<void>;
  encodeOpen(o: { file: string; width: number; height: number; fps: number; pixFmt: string; outArgs: string[];
    audio?: { file: string; start: number; duration: number; af?: string } }): Promise<number>;
  encodeWrite(id: number, data: Uint8Array | Uint16Array): Promise<boolean>;
  encodeFinish(id: number, cancel?: boolean): Promise<{ ok: boolean; error?: string }>;
  systemInfo?(): Promise<{ threads: number; totalGB: number; cpu: string }>;
  /** EDIT tab: one sound track mixed from files and line-up tone (electron/media.cjs mixAudio) */
  mixAudio(o: { out: string; seconds: number; parts: { file?: string; tone?: { hz: number; amp: number }; at: number; from: number; dur: number; gainDb: number; fadeIn: number; fadeOut: number; af?: string; inCurve?: string; outCurve?: string; vol?: { t: number; db: number }[] }[] }): Promise<{ ok: boolean; error?: string }>;
  /** EDIT tab: automatic subtitles from speech, by whisper.cpp on this PC (electron/whisper.cjs) */
  whisper?: {
    status(): Promise<WhisperStatus>;
    install(model: string): Promise<WhisperStatus>;
    transcribe(o: { parts: unknown[]; seconds: number; model: string; lang: string }): Promise<unknown>;
    cancel(): Promise<void>;
    openFolder(): Promise<string>;
    onProgress(fn: (p: { stage: string; got?: number; total?: number }) => void): () => void;
  };
  /** SOUND tab: any file's sound as a 48 kHz stereo WAV (bytes), and a WAV saved as MP3 (electron/media.cjs) */
  decodeAudio?(file: string): Promise<Uint8Array>;
  encodeMp3?(o: { out: string; wav: Uint8Array }): Promise<{ ok: boolean; error?: string }>;
  /** EDIT tab: keep read permission for files an edit uses, across restarts */
  keepReadable(paths: string[]): Promise<number>;
  pickOpen(o: { title?: string; filters?: { name: string; extensions: string[] }[]; folder?: boolean }): Promise<string | null>;
  pickSave(o: { title?: string; name?: string; filters?: { name: string; extensions: string[] }[] }): Promise<string | null>;
  pickFolder(): Promise<string | null>;
  writeFile(file: string, data: Uint8Array): Promise<boolean>;
  readFile(file: string): Promise<Uint8Array>;
  listFolder(dir: string): Promise<string[]>;
  showInFolder(file: string): Promise<boolean>;
  /** make a folder (and its parents) inside a folder the app may write to (the output folder, or one picked) */
  makeFolder(dir: string): Promise<boolean>;
  /** the file manager's own calls (src/files.ts) */
  files?: FilesBridge;
  /** the log files and problem warnings (src/log.ts) */
  log?: LogBridge;
  /** SETTINGS > Performance (src/ui/performance.ts) */
  perf?: PerfBridge;
}

export const bridge: Bridge | null = (globalThis as unknown as { fkic?: Bridge }).fkic ?? null;
