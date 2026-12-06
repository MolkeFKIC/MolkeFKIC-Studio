// CAMCORDER tab: the camcorder styles (generic period types, no makers' names) and everything you can set.
// A style fills in the settings; you can change any of them after.
import { cspec } from './cspec';

export type Format = 'vhs' | 'vhsc' | 'svhsc' | 'video8' | 'hi8' | 'dv';
export type Pickup = 'tube' | 'ccd1' | 'ccd3';
export type Body = 'shoulder' | 'compact' | 'palm';
export type Finder = 'mono' | 'lcd';
export type View = 'tv' | 'viewfinder' | 'signal';
export type Where = 'tape' | 'output' | 'viewfinder';
export type DateFmt = 'dmy' | 'dmyy' | 'mdy' | 'ymd' | 'dmon';
export type OsdId = 'rec' | 'counter' | 'remain' | 'battery' | 'speed' | 'zoom' | 'date' | 'time' | 'title' | 'fader' | 'ae'
  | 'wb' | 'focus' | 'eis' | 'audio' | 'warning' | 'timer' | 'shutter' | 'gain' | 'blc' | 'effect' | 'index' | 'badge'
  | 'centre' | 'frame';

export interface FormatInfo { label: string; tape: 'vhs' | 'video8' | 'dv'; quality: 'vhs' | 'svhs' | 'video8' | 'hi8' | 'dv'; from: number; minutes: number; badge: string }
export const FORMATS: Record<Format, FormatInfo> = {
  vhs:    { label: 'VHS (full-size cassette)', tape: 'vhs', quality: 'vhs', from: 1985, minutes: 180, badge: 'VHS' },
  vhsc:   { label: 'VHS-C (compact cassette)', tape: 'vhs', quality: 'vhs', from: 1985, minutes: cspec.v('CAM.tape', 'vhsc_ec30_sp_min'), badge: 'VHS-C' },
  svhsc:  { label: 'S-VHS-C (compact, 400 lines)', tape: 'vhs', quality: 'svhs', from: 1987, minutes: cspec.v('CAM.tape', 'vhsc_ec30_sp_min'), badge: 'S-VHS-C' },
  video8: { label: 'Video8 (8 mm)', tape: 'video8', quality: 'video8', from: 1985, minutes: cspec.v('CAM.tape', 'video8_p5_90_sp_min'), badge: '8mm' },
  hi8:    { label: 'Hi8 (8 mm, 400 lines)', tape: 'video8', quality: 'hi8', from: 1989, minutes: cspec.v('CAM.tape', 'video8_p5_90_sp_min'), badge: 'Hi8' },
  dv:     { label: 'Early digital (DV, 1995)', tape: 'dv', quality: 'dv', from: cspec.v('CAM.dv', 'from'), minutes: cspec.v('CAM.tape', 'dv_mini_sp_min'), badge: 'DV' },
};

/** A period camcorder type. Numbers marked in `sources` come from the camcorder spec; the rest are stand-ins
 *  between the sourced points (listed in `standIns`). */
export interface Style {
  id: string; name: string; year: number; format: Format; pickup: Pickup; body: Body; af: 'ir' | 'ttl'; finder: Finder;
  minLux: number; zoom: number; dzoom: number; eis: boolean; tvl: number; snr: number; sensorPx: number;
  vignette: number; detail: number; saturation: number;
  osdColour: string; edge: 'border' | 'shadow' | 'none'; dateFmt: DateFmt; clock: '12' | '24';
  extras: OsdId[];      // indicators this type shows by default
  sources: string[]; standIns: string; notes: string;
}

const tube = cspec.row('CAM.tube_camera').values as Record<string, number>;
const a1 = cspec.row('CAM.ccd_hi8_1989').values as Record<string, number>;
const ccdSnr = cspec.num('CAM.ccd_consumer_snr');
const p91 = cspec.row('CAM.palm_1991').values as Record<string, number>;

export const STYLES: Style[] = [
  { id: 'vhsc84', name: '1984 first VHS-C, 1/2 inch tube', year: 1984, format: 'vhsc', pickup: 'tube', body: 'compact', af: 'ir', finder: 'mono',
    minLux: tube.min_lux + 3, zoom: 6, dzoom: 1, eis: false, tvl: tube.tvl - 20, snr: tube.snr_db - 1, sensorPx: 0, vignette: 0.55, detail: 0.5, saturation: 0.85,
    osdColour: '#ffffff', edge: 'border', dateFmt: 'dmy', clock: '24', extras: ['rec', 'counter', 'battery'],
    sources: ['CAM.tube_camera', 'wiki-grc1'], standIns: 'lux, zoom, resolution and S/N scaled from the 1984 2/3 inch tube camera for the smaller 1/2 inch tube',
    notes: 'The first VHS-C camcorder (March 1984): a 1/2 inch Saticon tube, 20-minute compact cassette that plays in a home VHS with an adapter. Tube lag and comet tails.' },
  { id: 'tube85', name: '1985 shoulder VHS, single tube', year: 1985, format: 'vhs', pickup: 'tube', body: 'shoulder', af: 'ir', finder: 'mono',
    minLux: tube.min_lux, zoom: tube.zoom, dzoom: 1, eis: false, tvl: tube.tvl, snr: tube.snr_db, sensorPx: 0, vignette: 0.5, detail: 0.5, saturation: 0.9,
    osdColour: '#ffffff', edge: 'border', dateFmt: 'dmy', clock: '24', extras: ['rec', 'counter', 'battery', 'wb', 'focus', 'gain'],
    sources: ['CAM.tube_camera'], standIns: 'detail, saturation and vignetting by eye',
    notes: '2/3 inch Newvicon tube with a stripe filter, 300 lines, 45 dB, 7 lux at f/1.4, 8:1 zoom, 1 inch black-and-white viewfinder, indoor/outdoor and push white balance. Lag and comet tails in the highlights.' },
  { id: 'v8_86', name: '1986 first 8 mm handheld, CCD', year: 1986, format: 'video8', pickup: 'ccd1', body: 'compact', af: 'ir', finder: 'mono',
    minLux: 10, zoom: 6, dzoom: 1, eis: false, tvl: 250, snr: ccdSnr - 1, sensorPx: 500, vignette: 0.45, detail: 0.6, saturation: 0.9,
    osdColour: '#ffffff', edge: 'border', dateFmt: 'dmy', clock: '24', extras: ['rec', 'counter', 'battery', 'speed'],
    sources: ['CAM.colour_under', 'CAM.luma_bandwidth'], standIns: 'sensor size, lux and zoom between the 1984 tube and 1989 CCD sheets',
    notes: 'Small first-generation CCD, 6x zoom, 0.7 inch black-and-white viewfinder.' },
  { id: 'vhs87', name: '1987 full-size VHS shoulder camcorder, CCD', year: 1987, format: 'vhs', pickup: 'ccd1', body: 'shoulder', af: 'ttl', finder: 'mono',
    minLux: 10, zoom: 6, dzoom: 1, eis: false, tvl: 250, snr: ccdSnr - 1, sensorPx: 500, vignette: 0.4, detail: 0.6, saturation: 0.95,
    osdColour: '#ffffff', edge: 'border', dateFmt: 'dmy', clock: '24', extras: ['rec', 'counter', 'battery', 'speed', 'remain'],
    sources: ['rm-nvm5', 'CAM.tape'], standIns: 'lux, zoom and resolution between the sourced points',
    notes: 'The wedding and christening camcorder: full-size VHS cassette (3 hours), 1/2 inch CCD, on the shoulder (steadier), about 0.9 kg plus battery.' },
  { id: 'vhsc87', name: '1987 VHS-C compact, CCD', year: 1987, format: 'vhsc', pickup: 'ccd1', body: 'compact', af: 'ttl', finder: 'mono',
    minLux: 7, zoom: 6, dzoom: 1, eis: false, tvl: 260, snr: ccdSnr, sensorPx: 500, vignette: 0.45, detail: 0.7, saturation: 0.95,
    osdColour: '#ffffff', edge: 'border', dateFmt: 'dmy', clock: '24', extras: ['rec', 'counter', 'battery', 'speed', 'remain'],
    sources: ['CAM.tape'], standIns: 'lux, zoom, sensor between the sourced points',
    notes: 'The family camcorder: compact cassette (30 minutes SP), through-the-lens auto focus that hunts, auto white balance.' },
  { id: 'budget88', name: '1988 budget VHS-C, CCD', year: 1988, format: 'vhsc', pickup: 'ccd1', body: 'compact', af: 'ir', finder: 'mono',
    minLux: 10, zoom: 6, dzoom: 1, eis: false, tvl: 240, snr: ccdSnr - 2, sensorPx: 500, vignette: 0.55, detail: 0.8, saturation: 0.95,
    osdColour: '#ffffff', edge: 'border', dateFmt: 'dmy', clock: '24', extras: ['rec', 'counter', 'battery', 'speed'],
    sources: ['CAM.tape'], standIns: 'everything but the format: the cheapest camcorders of the time, softer lens, more vignetting, harder sharpening',
    notes: 'The cheapest camcorder in the shop: VHS-C, a basic CCD, infrared auto focus, few indicators.' },
  { id: 'passport89', name: '1989 passport-size 8 mm, CCD', year: 1989, format: 'video8', pickup: 'ccd1', body: 'palm', af: 'ttl', finder: 'mono',
    minLux: 4, zoom: 6, dzoom: 1, eis: false, tvl: 250, snr: ccdSnr, sensorPx: 500, vignette: 0.5, detail: 0.7, saturation: 1,
    osdColour: '#ffffff', edge: 'border', dateFmt: 'dmy', clock: '24', extras: ['rec', 'counter', 'battery', 'speed', 'remain', 'zoom'],
    sources: ['CAM.colour_under', 'CAM.luma_bandwidth'], standIns: 'lux and zoom (the smallest camcorder of its day; later sheets of the family give 0.6 lux and 10x)',
    notes: 'The famous "passport size" 8 mm camcorder: small enough for a coat pocket, one-handed, power zoom and auto focus, 8 mm sound (AFM).' },
  { id: 'hi8_89', name: '1989 Hi8 enthusiast, 1/2 inch CCD', year: 1989, format: 'hi8', pickup: 'ccd1', body: 'compact', af: 'ttl', finder: 'mono',
    minLux: a1.min_lux, zoom: a1.zoom, dzoom: 1, eis: false, tvl: 400, snr: ccdSnr + 1, sensorPx: 690, vignette: 0.35, detail: 0.6, saturation: 1,
    osdColour: '#ffffff', edge: 'border', dateFmt: 'dmy', clock: '24', extras: ['rec', 'counter', 'battery', 'speed', 'zoom', 'remain', 'audio'],
    sources: ['CAM.ccd_hi8_1989', 'CAM.fm_carriers'], standIns: 'S/N and sharpening',
    notes: '1/2 inch CCD, 420,000 pixels (400,000 effective), 10x zoom 8-80 mm, 25 lux minimum (the maker\'s figure), 0.7 inch black-and-white viewfinder. Sharpest analogue picture of the decade.' },
  { id: 'svhsc90', name: '1990 S-VHS-C compact', year: 1990, format: 'svhsc', pickup: 'ccd1', body: 'compact', af: 'ttl', finder: 'mono',
    minLux: 5, zoom: 8, dzoom: 1, eis: false, tvl: 400, snr: ccdSnr + 1, sensorPx: 690, vignette: 0.35, detail: 0.65, saturation: 1,
    osdColour: '#ffffff', edge: 'border', dateFmt: 'dmy', clock: '24', extras: ['rec', 'counter', 'battery', 'speed', 'zoom', 'remain', 'ae'],
    sources: ['CAM.fm_carriers', 'CAM.luma_bandwidth'], standIns: 'lux, zoom, sensor',
    notes: 'S-VHS in a compact cassette: 400 lines on tape, same 0.4 MHz colour as VHS. Programme auto-exposure modes.' },
  { id: 'palm91', name: '1991 VHS-C palmcorder, 1/3 inch CCD', year: 1991, format: 'vhsc', pickup: 'ccd1', body: 'palm', af: 'ttl', finder: 'mono',
    minLux: p91.min_lux, zoom: p91.zoom, dzoom: 1, eis: false, tvl: 250, snr: ccdSnr, sensorPx: 500, vignette: 0.45, detail: 0.75, saturation: 1,
    osdColour: '#ffffff', edge: 'border', dateFmt: 'dmy', clock: '24', extras: ['rec', 'counter', 'battery', 'speed', 'remain', 'zoom'],
    sources: ['CAM.palm_1991'], standIns: 'resolution and sharpening',
    notes: 'The 1990s family palmcorder: 1/3 inch CCD (320,000 pixels), 3 lux, 8x power zoom, 2/3 inch black-and-white viewfinder, titler in 8 colours, fades, 0.7 kg.' },
  { id: 'palm92', name: '1992 VHS-C palmcorder with stabiliser', year: 1992, format: 'vhsc', pickup: 'ccd1', body: 'palm', af: 'ttl', finder: 'mono',
    minLux: 3, zoom: 12, dzoom: 2, eis: true, tvl: 260, snr: ccdSnr, sensorPx: 500, vignette: 0.5, detail: 0.85, saturation: 1.05,
    osdColour: '#ffffff', edge: 'border', dateFmt: 'dmon', clock: '12', extras: ['rec', 'counter', 'battery', 'speed', 'zoom', 'eis', 'remain', 'effect'],
    sources: ['CAM.shake'], standIns: 'lux, zoom, stabiliser crop',
    notes: 'One-hand palmcorder, 12x optical and 24x digital zoom (blocky), electronic image stabiliser that crops in, heavy sharpening, digital effects.' },
  { id: 'lcd93', name: '1993 8 mm with colour LCD screen', year: 1993, format: 'video8', pickup: 'ccd1', body: 'palm', af: 'ttl', finder: 'lcd',
    minLux: 2, zoom: 10, dzoom: 2, eis: false, tvl: 250, snr: ccdSnr, sensorPx: 500, vignette: 0.45, detail: 0.8, saturation: 1.05,
    osdColour: '#ffffff', edge: 'shadow', dateFmt: 'dmon', clock: '12', extras: ['rec', 'counter', 'battery', 'speed', 'zoom', 'remain', 'ae'],
    sources: ['CAM.evf'], standIns: 'lux, zoom, LCD resolution',
    notes: 'A small colour LCD screen you look at from arm\'s length, 1/3 inch CCD, 10x / 20x digital zoom.' },
  { id: 'hi8_95', name: '1995 Hi8 palmcorder', year: 1995, format: 'hi8', pickup: 'ccd1', body: 'palm', af: 'ttl', finder: 'mono',
    minLux: 1, zoom: 12, dzoom: 4, eis: true, tvl: 400, snr: ccdSnr + 1, sensorPx: 690, vignette: 0.4, detail: 0.75, saturation: 1.05,
    osdColour: '#ffffff', edge: 'shadow', dateFmt: 'dmon', clock: '12', extras: ['rec', 'counter', 'battery', 'speed', 'zoom', 'eis', 'remain', 'audio'],
    sources: ['CAM.fm_carriers', 'sony-tr311 (lead)'], standIns: 'lux (later sheets give 0.4-0.7 lux), zoom, stabiliser',
    notes: 'Late analogue Hi8: low-light CCD, stabiliser, 48x digital zoom, stereo hi-fi sound.' },
  { id: 'dv95', name: '1995 early digital, 3 CCD (DV)', year: 1995, format: 'dv', pickup: 'ccd3', body: 'compact', af: 'ttl', finder: 'lcd',
    minLux: 4, zoom: 10, dzoom: 2, eis: true, tvl: 500, snr: ccdSnr + 4, sensorPx: 720, vignette: 0.3, detail: 0.5, saturation: 1,
    osdColour: '#ffffff', edge: 'shadow', dateFmt: 'dmon', clock: '24', extras: ['rec', 'counter', 'battery', 'zoom', 'eis', 'remain', 'audio'],
    sources: ['CAM.dv'], standIns: 'lux, CCD S/N, the DV quantiser',
    notes: 'The first digital camcorders (late 1995): three 1/3 inch CCDs, 720 x 576 4:2:0 at 25 Mbit/s with 5:1 DCT compression, no tape noise or dropouts, slight blockiness on fine detail.' },
];

export interface OsdEl { on: boolean; where: Where; x: number; y: number; scale: number; colour: string; blink: boolean; text: string; showFor: number } // showFor: seconds after REC it shows (0 = always)
export interface OsdInfo { label: string; text: string; help: string; x: number; y: number; where: Where; options?: string[] }
/** Every indicator a 1985-95 camcorder might show. x, y = top left, as a fraction of the 4:3 picture. */
export const OSD: Record<OsdId, OsdInfo> = {
  rec:     { label: 'REC / standby', text: 'REC', x: 0.07, y: 0.07, where: 'viewfinder', options: ['REC', 'STBY', 'PAUSE', 'REC PAUSE'], help: 'Recording or standby. A red dot comes before REC; it blinks in standby.' },
  counter: { label: 'Tape counter', text: '', x: 0.72, y: 0.07, where: 'viewfinder', help: 'Runs with the clip (hours:minutes:seconds). Its start is set below.' },
  remain:  { label: 'Tape remaining', text: '', x: 0.72, y: 0.14, where: 'viewfinder', help: 'Minutes of tape left, counting down from the cassette length.' },
  battery: { label: 'Battery', text: '', x: 0.07, y: 0.14, where: 'viewfinder', help: 'Battery gauge. It blinks when nearly flat.' },
  speed:   { label: 'Tape speed (SP / LP)', text: '', x: 0.07, y: 0.21, where: 'viewfinder', help: 'SP or LP, from the tape speed setting.' },
  zoom:    { label: 'Zoom bar', text: '', x: 0.30, y: 0.07, where: 'viewfinder', help: 'W ... T bar following the zoom. Past the optical end it shows the digital zoom part.' },
  date:    { label: 'Date', text: '', x: 0.07, y: 0.80, where: 'tape', help: 'The date stamp. On tape = burnt into the recording, as with DATE REC on.' },
  time:    { label: 'Time', text: '', x: 0.07, y: 0.87, where: 'tape', help: 'The clock. Set it running to tick along with the clip.' },
  title:   { label: 'Title (titler)', text: 'HAPPY BIRTHDAY', x: 0.25, y: 0.50, where: 'tape', help: 'The titler: up to 3 lines (use | for a new line). Capitals only, like the character ROMs.' },
  fader:   { label: 'Fader indicator', text: 'FADER', x: 0.42, y: 0.21, where: 'viewfinder', help: 'Shown while the fader is working.' },
  ae:      { label: 'Programme AE', text: 'SPORTS', x: 0.07, y: 0.28, where: 'viewfinder', options: ['SPORTS', 'PORTRAIT', 'LOW LUX', 'SPOTLIGHT', 'SAND SNOW', 'TWILIGHT', 'AUTO'], help: 'The exposure programme in use.' },
  wb:      { label: 'White balance', text: '', x: 0.80, y: 0.21, where: 'viewfinder', help: 'A sun (outdoor), a bulb (indoor), AWB or HOLD, from the white balance setting.' },
  focus:   { label: 'Focus mode', text: '', x: 0.88, y: 0.21, where: 'viewfinder', help: 'AF or MF, from the focus setting.' },
  eis:     { label: 'Stabiliser', text: '', x: 0.88, y: 0.28, where: 'viewfinder', help: 'A shaking hand with EIS, shown when the stabiliser is on.' },
  audio:   { label: 'Sound', text: 'STEREO', x: 0.72, y: 0.28, where: 'viewfinder', options: ['STEREO', 'MONO', 'HI-FI', 'PCM', 'MIC'], help: 'The sound mode.' },
  warning: { label: 'Warning', text: 'LOW LIGHT', x: 0.36, y: 0.60, where: 'viewfinder', options: ['LOW LIGHT', 'TAPE END', 'NO TAPE', 'CONDENSATION', 'CHECK TAPE', 'BATTERY', 'TAPE PROTECTED', 'C:31:11'], help: 'A blinking warning. LOW LIGHT can follow the camera\'s gain automatically.' },
  timer:   { label: 'Self timer / interval', text: 'SELF TIMER 10', x: 0.36, y: 0.28, where: 'viewfinder', options: ['SELF TIMER 10', 'INT REC', 'REC TIMER'], help: 'Timer recording.' },
  shutter: { label: 'Shutter speed', text: '1/250', x: 0.72, y: 0.35, where: 'viewfinder', options: ['1/50', '1/120', '1/250', '1/500', '1/1000', '1/4000', '1/10000'], help: 'The high-speed shutter setting.' },
  gain:    { label: 'Gain up', text: '', x: 0.07, y: 0.35, where: 'viewfinder', help: 'GAIN UP (or the dB) when the camera\'s auto gain is lifting the picture.' },
  blc:     { label: 'Backlight (BLC)', text: 'BLC', x: 0.88, y: 0.35, where: 'viewfinder', help: 'Backlight compensation on. Turning it on also opens the exposure.' },
  effect:  { label: 'Digital effect', text: 'D.ZOOM', x: 0.07, y: 0.42, where: 'viewfinder', options: ['D.ZOOM', 'STROBE', 'MOSAIC', 'SEPIA', 'B/W', 'NEG', 'STILL', 'WIDE', 'TELE MACRO'], help: 'Digital effect name. D.ZOOM follows the zoom automatically.' },
  index:   { label: 'Index mark', text: 'INDEX', x: 0.42, y: 0.14, where: 'viewfinder', help: 'INDEX for the first 3 seconds of a recording.' },
  badge:   { label: 'Format badge', text: '', x: 0.83, y: 0.80, where: 'viewfinder', help: 'The tape format\'s name. Edit the text if you want something else.' },
  centre:  { label: 'Centre marker', text: '', x: 0.49, y: 0.47, where: 'viewfinder', help: 'A small cross in the middle of the viewfinder.' },
  frame:   { label: 'Safe-area corners', text: '', x: 0.05, y: 0.05, where: 'viewfinder', help: 'Corner marks showing the area a TV will show. Scale changes the mark size.' },
};
export const OSD_IDS = Object.keys(OSD) as OsdId[];

export interface CamSettings {
  style: string;
  format: Format; speed: 'SP' | 'LP';
  view: View; tvChainHome: boolean;     // view 'tv': through the TV Chain's home set (L, M) - always the home TV path
  // light and the autos
  sceneLux: number; sceneK: number;     // how bright the scene was, and its light's colour (6500 = as the picture is)
  exposure: 'auto' | 'manual'; manualEV: number; blc: boolean;
  wb: 'auto' | 'indoor' | 'outdoor' | 'hold';
  focus: 'auto' | 'manual'; manualBlur: number; huntAtStart: boolean; huntOnChange: boolean; huntTimes: string;
  shake: number; eis: boolean; seed: number;
  zoomFrom: number; zoomTo: number; zoomAt: number; zoomSecs: number;   // 1 = widest; up to optical x digital
  fadeIn: number; fadeOut: number; fadeTo: 'black' | 'white';
  clipSeconds: number;                   // how long a still runs as a clip (preview and export)
  time: number;                          // preview time in seconds
  // the recording
  copies: number; tracking: number; dropouts: number; tapeNoise: boolean; recGlitch: boolean; jitter: number; // jitter: x the TV Chain's timebase jitter (N.timebase_jitter)
  // the clock and the indicators
  dateStart: string; clockRuns: boolean; dateFmt: DateFmt; clock: '12' | '24'; seconds: boolean;
  counterStart: number; battery: number; edge: 'border' | 'shadow' | 'none';
  osd: Record<OsdId, OsdEl>;
  sound: CamSound;
}

export interface CamSound {
  on: boolean;
  mic: 'auto' | 'mono' | 'stereo';
  alc: boolean;          // automatic level control (off = the level you set, on enthusiast models)
  motors: number;        // x the stand-in level of transport and zoom motor noise (0 = none)
  handling: number;      // x the bumps (they also follow the hand shake setting)
  wind: number;          // 0 = indoors, 1 = a breezy day, 2 = a gale
  windCut: boolean;      // the wind-cut switch (a high-pass)
  levelDb: number;       // manual record level when the AGC is off
}
export const SOUND_DEFAULT: CamSound = { on: true, mic: 'auto', alc: true, motors: 1, handling: 1, wind: 0, windCut: false, levelDb: 0 };

export const styleOf = (id: string) => STYLES.find((s) => s.id === id) ?? STYLES.find((s) => s.id === 'hi8_89')!;

export function osdDefaults(st: Style): Record<OsdId, OsdEl> {
  const out = {} as Record<OsdId, OsdEl>;
  for (const id of OSD_IDS) {
    const o = OSD[id];
    const on = id === 'date' || id === 'time' || st.extras.includes(id);
    out[id] = { on, where: o.where, x: o.x, y: o.y, scale: 1, colour: st.osdColour, blink: false, text: o.text || (id === 'badge' ? FORMATS[st.format].badge : ''), showFor: 0 };
  }
  return out;
}

export function camDefaults(styleId = 'vhsc87'): CamSettings {
  const st = styleOf(styleId);
  return {
    style: st.id, format: st.format, speed: 'SP', view: 'tv', tvChainHome: true,
    sceneLux: 400, sceneK: 6500, exposure: 'auto', manualEV: 0, blc: false, wb: 'auto',
    focus: 'auto', manualBlur: 0, huntAtStart: true, huntOnChange: true, huntTimes: '',
    shake: 1, eis: st.eis, seed: 1,
    zoomFrom: 1, zoomTo: 1, zoomAt: 0, zoomSecs: 3,
    fadeIn: 0, fadeOut: 0, fadeTo: 'black', clipSeconds: 6, time: 2,
    copies: 0, tracking: 0, dropouts: 2, tapeNoise: true, recGlitch: false, jitter: 1,
    dateStart: `${st.year}-07-14T14:32:05`, clockRuns: true, dateFmt: st.dateFmt, clock: st.clock, seconds: false,
    counterStart: 0, battery: 0.8, edge: st.edge,
    osd: osdDefaults(st),
    sound: { ...SOUND_DEFAULT },
  };
}

/** Switch to a style: the camera's own numbers and indicators change; your scene, clip, clock and layout of
 *  elements you moved stay. */
export function applyStyle(c: CamSettings, id: string): CamSettings {
  const st = styleOf(id), d = camDefaults(id);
  const osd = { ...c.osd };
  for (const k of OSD_IDS) osd[k] = { ...c.osd[k], on: d.osd[k].on, colour: k === 'rec' ? c.osd[k].colour : d.osd[k].colour, text: k === 'badge' ? d.osd[k].text : c.osd[k].text };
  return { ...c, style: st.id, format: st.format, eis: st.eis, dateFmt: st.dateFmt, clock: st.clock, edge: st.edge,
    dateStart: c.dateStart.replace(/^\d{4}/, String(st.year)), osd };
}

/** Saved settings over the defaults, keeping only known keys with the right types. */
export function mergeCam(saved: unknown): CamSettings {
  const base = camDefaults(typeof (saved as CamSettings)?.style === 'string' ? (saved as CamSettings).style : undefined);
  const walk = (dst: Record<string, unknown>, src: unknown) => {
    if (!src || typeof src !== 'object') return;
    for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
      if (!(k in dst)) continue;
      const d = dst[k];
      if (d && typeof d === 'object') walk(d as Record<string, unknown>, v);
      else if (typeof v === typeof d) dst[k] = v;
    }
  };
  walk(base as unknown as Record<string, unknown>, saved);
  return base;
}
