// TV Chain: the export choices and the FFmpeg output arguments they turn into (kept apart so tools can test them).

export type Container = 'mp4' | 'mov' | 'mkv';
export type OutSize = 'sq768' | 'pal720' | 'hd1440' | 'hd1920';
export type OutMotion = '25i' | '50p' | '25p';
export interface VideoExport {
  kind: 'video'; file: string; container: Container; size: OutSize; motion: OutMotion; sound: boolean;
}
export interface SequenceExport { kind: 'png16' | 'exr'; folder: string; base: string }
export interface Range { from: number; to: number } // in 25 Hz frames, `to` exclusive

export const SIZES: Record<OutSize, string> = {
  sq768: '768 x 576 (4:3, square pixels)', pal720: '720 x 576 PAL (non-square, flagged 4:3)',
  hd1440: '1440 x 1080 (4:3 HD, upscaled)', hd1920: '1920 x 1080 (4:3 in a 16:9 frame)',
};
export const CONTAINERS: Record<Container, string> = {
  mp4: 'MP4, H.264 (for sharing)', mov: 'MOV, ProRes 422 HQ (for editing)', mkv: 'MKV, FFV1 lossless (archive)',
};
export const MOTIONS: Record<OutMotion, string> = {
  '25i': '25i interlaced (true PAL)', '50p': '50p (each field its own frame: smooth on modern screens)', '25p': '25p progressive',
};

/** The H.264 encoder to use: the best one this FFmpeg has (the LGPL build has no x264). */
export function h264(encoders: string[]): { name: string; args: string[] } {
  if (encoders.includes('libx264')) return { name: 'libx264', args: ['-c:v', 'libx264', '-preset', 'slow', '-crf', '16'] };
  for (const e of ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_mf', 'libopenh264']) {
    if (encoders.includes(e)) return { name: e, args: ['-c:v', e, '-b:v', '16M', ...(e === 'h264_mf' ? ['-rate_control', 'cbr'] : [])] };
  }
  return { name: 'mpeg4', args: ['-c:v', 'mpeg4', '-q:v', '2'] };
}

export function outputArgs(x: VideoExport, encoders: string[]) {
  const vf: string[] = [];
  const hd = x.size === 'hd1440' || x.size === 'hd1920';
  const matrix = hd ? 'bt709' : 'bt601';
  const il = x.motion === '25i' ? ':interl=1' : '';
  if (x.motion === '50p') vf.push('bwdif=mode=send_field:parity=tff');
  if (x.size === 'pal720') vf.push(`scale=702:576:flags=lanczos${il}`, 'pad=720:576:9:0');
  else if (x.size === 'hd1440') vf.push(`scale=1440:1080:flags=lanczos${il}`, 'setsar=1');
  else if (x.size === 'hd1920') vf.push(`scale=1440:1080:flags=lanczos${il}`, 'pad=1920:1080:240:0', 'setsar=1');
  else vf.push('setsar=1');
  const fmt = x.container === 'mp4' ? 'yuv420p' : x.container === 'mov' ? 'yuv422p10le' : 'yuv422p10le';
  vf.push(`scale=out_color_matrix=${matrix}:out_range=tv${il}`, `format=${fmt}`, x.size === 'pal720' ? 'setsar=r=128/117:max=1000' : 'setsar=1');
  const args = ['-vf', vf.join(',')];
  let enc = 'ffv1';
  if (x.container === 'mp4') { const h = h264(encoders); enc = h.name; args.push(...h.args, '-movflags', '+faststart'); }
  else if (x.container === 'mov') { enc = 'prores_ks'; args.push('-c:v', 'prores_ks', '-profile:v', '3', '-vendor', 'apl0'); }
  else args.push('-c:v', 'ffv1', '-level', '3', '-g', '1', '-slices', '4');
  // 25i: the frames already hold both fields woven together. Software encoders code them as fields; the graphics-card
  // encoders (NVENC, Quick Sync, AMF, Media Foundation) mostly can't (recent NVIDIA cards have no field encoding and
  // FFmpeg stops), so they code the woven frame whole and the file is only flagged top field first.
  if (x.motion === '25i') {
    if (enc === 'libx264' || enc === 'mpeg4' || enc === 'prores_ks' || enc === 'ffv1') args.push('-flags', '+ildct+ilme');
    args.push('-field_order', 'tt', ...(enc === 'libx264' ? ['-x264opts', 'tff=1'] : []));
  }
  const sp = hd ? 'bt709' : x.size === 'sq768' ? 'bt709' : 'bt470bg';
  args.push('-color_primaries', sp, '-color_trc', 'iec61966-2-1', '-colorspace', hd ? 'bt709' : 'bt470bg', '-color_range', 'tv');
  args.push('-r', x.motion === '50p' ? '50' : '25');
  if (x.sound) args.push('-c:a', x.container === 'mp4' ? 'aac' : x.container === 'mov' ? 'pcm_s16le' : 'flac', ...(x.container === 'mp4' ? ['-b:a', '192k'] : []), '-shortest');
  return { args, encoder: enc, pixFmt: x.container === 'mp4' ? 'rgb24' : 'rgb48le' };
}

