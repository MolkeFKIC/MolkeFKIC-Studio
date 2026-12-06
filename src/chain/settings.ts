// TV Chain: the settings a render uses. Every default comes from the spec table (SpecTable), and each control
// records which spec row it stands for, so tooltips and the Run Log can show the source.
import { SpecTable } from './spec';

export type Path = 'studio' | 'home';
export type Framing = 'cut' | 'letterbox' | 'squeeze';
/** Moving the picture inside the frame before the chain sees it (a pre-step, like lining up a rostrum camera).
 *  zoom 1 = the framing's own size; x, y = where the picture's centre sits, as a fraction of the picture width
 *  (702 samples) and height (576 lines) from the frame's centre (+x right, +y down). Left out or {1, 0, 0}: the
 *  picture is framed exactly as before (the golden outputs check this). It belongs to the picture, not the look,
 *  so saved looks and LUTs never carry it. */
export interface Place { zoom: number; x: number; y: number }
export const PLACE_IDENTITY: Place = { zoom: 1, x: 0, y: 0 };
export const isIdentityPlace = (p?: Place | null) => !p || (p.zoom === 1 && p.x === 0 && p.y === 0);
export type Origin = 'camera' | 'film';
export type Pickup = 'tube' | 'ccd';
/** 16mm camera negatives in the window (stock number, EI). */
export type Stock = '7291' | '7294' | '7292' | '7297' | '7248' | '7245' | '7296' | '7293' | '7298' | '7287';
/** Telecines in the window: flying-spot (CRT) machines and CCD line-array machines, by the year the type arrived. */
export type Machine = 'fs1975' | 'fs1987' | 'fs1989' | 'fs1993' | 'ccd1979' | 'ccd1989' | 'ccd1993';
/** Studio videotape formats in the window (stage I). */
export type TapeFormat = 'c1' | 'umatic' | 'umaticSP' | 'betacam' | 'betacamSP' | 'mii' | 'd1' | 'd2' | 'd3' | 'd5' | 'digibeta';

export interface ChainSettings {
  path: Path;                 // studio master (camera to studio monitor) or home TV (off air)
  framing: Framing;           // how a wide picture goes into the 4:3 frame
  place?: Place;              // optional move / zoom of the picture in the frame (set per picture, never in a look)
  exposureEV: number;         // fine exposure trim: scene light x 2^EV (on top of the key light)
  year: number;               // the year the picture is made in (Era lock hides what didn't exist yet)
  eraLock: boolean;
  origin: Origin;             // a video camera (stages C, D) or 16mm film and a telecine (stages E, F)
  on: { B: boolean; C: boolean; D: boolean; G: boolean; H: boolean; I: boolean; J: boolean; K: boolean; N: boolean; M: boolean };
  A: { keyLux: number; fader: number; balanceK: number };
  B: { amount: number; centreFault: boolean };
  C: { pickup: Pickup;
    lag: 'biased' | 'unbiased' | 'off'; lag60: number; highlight: 'none' | 'dbc'; tubeSnr: number; mtf: boolean; tubeReg: number;
    ccdSnr: number; gainDb: number; smear: 'fit' | 'it'; ccdReg: number; fieldIntegration: boolean };
  E: { stock: Stock; filter85: boolean; autoStop: boolean; gamma: number; grain: number; weave: number; dirt: number; seed: number };
  F: { machine: Machine; gamma: number; gainDb: number; lift: number; transferLift: number; weaveCorrection: boolean; grainReduction: boolean };
  D: { gamma: 'generic' | 'bbc'; knee: boolean; kneePoint: number; kneeSlope: number; clip: number;
    saturation: number; hDetail: number; hDetailMHz: number; coring: number; vDetail: number };
  H: { legaliser: boolean };
  I: { format: TapeFormat; generations: number; noise: boolean; seed: number };
  K: { snrDb: number; echo: boolean; echoUs: number; echoDb: number; seed: number;
    deflector: boolean; hop1Snr: number; hop1EchoUs: number; hop1EchoDb: number; hop2Snr: number; hop2EchoUs: number; hop2EchoDb: number;
    outages: number; impulses: number };
  N: { speed: 'SP' | 'LP'; noise: boolean; overshoot: number; jitterNs: number; headShiftUs: number; tracking: number; dropouts: number; seed: number };
  L: { decoder: 'PAL-D' | 'PAL-S'; phaseDeg: number; notchDb: number; notchMHz: number; chromaQ: number;
    peaking: number; chromaDelayNs: number };
  M: { gamma: number; contrast: number; overscan: number; phosphors: 'home' | 'ebu' };
}

/** Which spec row each control stands for (for tooltips and the Run Log). */
export const SOURCE: Record<string, string> = {
  exposureEV: 'A.key_illuminance', 'A.keyLux': 'A.key_illuminance', 'A.fader': 'A.lamp_colour_temperature',
  'A.balanceK': 'A.camera_alignment_reference',
  'B.amount': 'B.lens_mtf_lateral_ca_vignetting_flare_breathing', 'B.centreFault': 'B.centre_softness_fault_teardrop_link_125',
  'C.lag': 'C.tube_decay_lag_no_bias_light_low_key_xq1020', 'C.lag60': 'C.tube_lag_biased', 'C.highlight': 'C.comet_tail_threshold_no_act',
  'C.tubeSnr': 'C.tube_s_n_late_studio', 'C.mtf': 'C.tube_modulation_depth_at_400_tvl_5_mhz_xq1020', 'C.tubeReg': 'C.tube_registration_error',
  'C.ccdSnr': 'C.ccd_s_n', 'C.gainDb': 'C.ccd_gain', 'C.smear': 'C.ccd_smear', 'C.ccdReg': 'C.ccd_registration',
  'C.fieldIntegration': 'C.ccd_vertical_resolution_evs', 'C.pickup': 'C.tube_target_transfer_gamma',
  'E.stock': 'E.stock_16mm_day_interior', 'E.filter85': 'E.stock_16mm_day_interior', 'E.autoStop': 'E.stock_16mm_day_interior',
  'E.gamma': 'E.negative_gamma_characteristic_slope', 'E.grain': 'E.grain_7248', 'E.weave': 'E.gate_weave_small_screens',
  'E.dirt': 'E.dirt_sparkle', 'F.machine': 'F.machine_type', 'F.gamma': 'F.gamma_attenuator', 'F.gainDb': 'F.tarif_master_gain',
  'F.lift': 'F.master_lift', 'F.transferLift': 'F.transfer_lift', 'F.weaveCorrection': 'F.electronic_weave_correction',
  'F.grainReduction': 'F.grain_reduction',
  'D.gamma': 'D.gamma_generic_itv_rt', 'D.knee': 'D.knee_point', 'D.kneePoint': 'D.knee_point', 'D.kneeSlope': 'D.knee_slope',
  'D.clip': 'D.white_clip', 'D.saturation': 'D.saturation', 'D.hDetail': 'D.horizontal_detail_peaking',
  'D.hDetailMHz': 'D.horizontal_detail_peaking', 'D.coring': 'D.detail_level_bbc_vs_factory', 'D.vDetail': 'D.vertical_detail',
  G: 'G.8_bit_quantising', 'H.legaliser': 'H.legaliser', H: 'H.composite_signal', J: 'J.modulation',
  'I.format': 'I.generations_in_a_1990_chain', 'I.generations': 'I.generation_noise', 'I.seed': 'I.generation_noise', 'I.noise': 'I.generation_noise', 'N.noise': 'N.luma_s_n_sp',
  'K.deflector': 'K.deflector_hop', 'K.hop1Snr': 'K.deflector_hop', 'K.hop2Snr': 'K.deflector_hop', 'K.hop1EchoUs': 'K.deflector_hop',
  'K.hop1EchoDb': 'K.deflector_hop', 'K.hop2EchoUs': 'K.deflector_hop', 'K.hop2EchoDb': 'K.deflector_hop', 'K.outages': 'K.deflector_hop',
  'K.impulses': 'K.impulse_interference',
  'N.speed': 'N.tape_speed_writing_speed', 'N.overshoot': 'N.white_dark_clip_after_emphasis', 'N.jitterNs': 'N.timebase_jitter',
  'N.headShiftUs': 'N.head_switch', 'N.tracking': 'N.tracking_noise_band', 'N.dropouts': 'N.dropouts', 'N.seed': 'N.dropouts',
  'K.snrDb': 'K.thermal_noise_snow', 'K.echo': 'K.echoes_ghosts', 'K.echoUs': 'K.echoes_ghosts', 'K.echoDb': 'K.echoes_ghosts',
  'L.decoder': 'L.pal_decoder', 'L.phaseDeg': 'L.phase_error_saturation', 'L.notchDb': 'L.notch_depth',
  'L.notchMHz': 'L.notch_3_db_width', 'L.chromaQ': 'L.tda8362_chroma_bandpass_q', 'L.peaking': 'L.luma_peaking',
  'L.chromaDelayNs': 'L.delay_line_non_delayed_path',
  'M.gamma': 'M.display_gamma', 'M.contrast': 'M.black_floor_home_room_light', 'M.overscan': 'M.overscan',
  'M.phosphors': 'M.home_phosphors_philips_a34eac_14',
};

/** The spec's own defaults for a path. Studio master: no transmitter, no reception, a studio monitor.
 *  Home TV: look a's off-air chain (Maghera VHF, 44 dB, a 1989 home set). */
export function defaults(s: SpecTable, path: Path): ChainSettings {
  const home = path === 'home';
  return {
    path, framing: 'cut', exposureEV: 0, year: 1995, eraLock: true, origin: 'camera',
    on: { B: true, C: true, D: true, G: true, H: true, I: true, J: home, K: home, N: false, M: true },
    // A: look a's studio lighting; the dimmer fader at 7 (49 % output, 2950 K) is the lighting reference
    A: { keyLux: s.num('A.key_illuminance'), fader: s.v('A.lamp_colour_temperature', 'fader_example'), balanceK: s.v('A.camera_alignment_reference', 'cct_K') },
    B: { amount: s.num('B.lens_mtf_lateral_ca_vignetting_flare_breathing'), centreFault: false },
    // C: look a is a 1995 CCD camera; the tube settings are look b's (1987)
    C: { pickup: 'ccd',
      lag: 'biased', lag60: s.num('C.tube_lag_biased'), highlight: 'none', tubeSnr: s.num('C.tube_s_n_late_studio'), mtf: true,
      tubeReg: s.num('C.tube_registration_error'),
      ccdSnr: s.num('C.ccd_s_n'), gainDb: s.num('C.ccd_gain'), smear: 'fit', ccdReg: 0.05, fieldIntegration: true },
    // E and F: look c, a 1990 16mm insert on a flying-spot telecine
    E: { stock: '7248', filter85: true, autoStop: true, gamma: s.num('E.negative_gamma_characteristic_slope'), grain: 1,
      weave: 0.25, dirt: 1, seed: 1 },
    F: { machine: 'fs1987', gamma: s.num('F.gamma_attenuator'), gainDb: s.num('F.tarif_master_gain'), lift: s.num('F.master_lift'),
      transferLift: s.num('F.transfer_lift'), weaveCorrection: false, grainReduction: false },
    D: {
      gamma: 'generic', knee: true,
      kneePoint: s.num('D.knee_point'), kneeSlope: s.v('D.knee_slope', 'gamma_domain'), clip: s.num('D.white_clip'),
      saturation: s.num('D.saturation'),
      hDetail: s.v('D.horizontal_detail_peaking', 'gain'), hDetailMHz: s.v('D.horizontal_detail_peaking', 'centre_mhz'),
      coring: 0.01, // stand-in: BBC menu "coring 6" has no unit we can convert; 1 % of white
      vDetail: 0.3, // look a, line 441
    },
    H: { legaliser: false },
    // I: look a's master, Digital Betacam, 2 generations (format unconfirmed for Father Ted)
    I: { format: 'digibeta', generations: 2, noise: true, seed: 1 },
    // K: the deflector numbers are look d's (all stand-ins: no measured deflector exists in the sources)
    K: { snrDb: s.num('K.thermal_noise_snow'), echo: false, echoUs: 1, echoDb: -20, seed: 1,
      deflector: false, hop1Snr: 32, hop1EchoUs: 2, hop1EchoDb: -10, hop2Snr: 38, hop2EchoUs: 0.5, hop2EchoDb: -14, outages: 1, impulses: 10 },
    // N: look e, an off-air recording (SP by default; look e itself is LP)
    N: { speed: 'SP', noise: true, overshoot: (s.v('N.white_dark_clip_after_emphasis', 'overshoot_min_pct') + s.v('N.white_dark_clip_after_emphasis', 'overshoot_max_pct')) / 2,
      jitterNs: s.num('N.timebase_jitter'), headShiftUs: s.v('N.head_switch', 'shift_us'), tracking: 0, dropouts: 2, seed: 1 },
    L: {
      decoder: 'PAL-D', phaseDeg: 0,
      notchDb: s.num('L.notch_depth'), notchMHz: s.num('L.notch_3_db_width'),
      chromaQ: s.num('L.tda8362_chroma_bandpass_q'), // proposal gap 23 (Q 3, TDA8362 data sheet), pending MolkeFKIC's OK
      peaking: home ? s.num('L.luma_peaking') : 0,
      chromaDelayNs: home ? s.num('L.delay_line_non_delayed_path') : 0,
    },
    M: {
      gamma: s.num('M.display_gamma'),
      contrast: home ? s.v('M.black_floor_home_room_light', 'home_contrast') : s.v('M.black_floor_home_room_light', 'monitor_contrast_min'),
      overscan: home ? s.num('M.overscan') : 0,
      phosphors: home ? 'home' : 'ebu',
    },
  };
}

/** Merge saved settings over the defaults, keeping only known keys with the right types. */
export function merge(base: ChainSettings, saved: unknown): ChainSettings {
  const out = structuredClone(base) as unknown as Record<string, unknown>;
  const walk = (dst: Record<string, unknown>, src: unknown) => {
    if (!src || typeof src !== 'object') return;
    for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
      if (!(k in dst)) continue;
      const d = dst[k];
      if (d && typeof d === 'object') walk(d as Record<string, unknown>, v);
      else if (typeof v === typeof d) dst[k] = v;
    }
  };
  walk(out, saved);
  return out as unknown as ChainSettings;
}
