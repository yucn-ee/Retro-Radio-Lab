/**
 * Receiver_Core shared state (Req 2). Extends the Milestone 1 `ReceiverStateData`
 * of `src/state/receiverState.ts` with the nine game-facing control parameters.
 * The four Milestone 1 fields (`bpfCenterHz`, `bpfBandwidthHz`, `bpfSections`,
 * `outputGain`) are DERIVED from the controls by `deriveM1State` and cannot be
 * patched directly; this keeps `renderReceiver` and friends unchanged in signature.
 *
 * Pure TypeScript: no DOM, no `window`, no import from `src/game-preview/*`.
 */
import type { ReceiverStateData as M1ReceiverStateData } from "../state/receiverState";
import { rfFilterParams } from "./rfFilter";
import { mapDialToScaled } from "./tuningMapper";

/** Allowed RF_Filter settings. */
export type RfBandwidthSetting = "wide" | "medium" | "narrow";
/** Allowed detector modes. */
export type DetectorMode = "ideal" | "rc";

/** The four Milestone 1 fields, as derived values. */
export type DerivedM1State = Pick<
  M1ReceiverStateData,
  "bpfCenterHz" | "bpfBandwidthHz" | "bpfSections" | "outputGain"
>;

/** Names of the control parameters (the only keys `set()` accepts). */
export const CONTROL_KEYS = [
  "power",
  "tuningKhz",
  "volume",
  "rfBandwidthSetting",
  "antennaAngleDeg",
  "serviceMode",
  "detectorMode",
  "detectorTauUs",
  "audioLpfCutoffHz",
] as const;

/** Control-parameter ranges (Interface Catalogue). */
export const STATE_RANGES = {
  /** Game_Dial kHz; integer multiple of the 1 kHz step. Mirrors `GAME_DIAL` of task 4.1. */
  tuningKhz: { min: 600, max: 1600, step: 1 },
  volume: { min: 0, max: 1 },
  /** Degrees, [0, 180) (upper bound exclusive). */
  antennaAngleDeg: { min: 0, maxExclusive: 180 },
  /** Microseconds, [20, 2000]. */
  detectorTauUs: { min: 20, max: 2000 },
  /** Hz, [1200, 6000]. */
  audioLpfCutoffHz: { min: 1200, max: 6000 },
} as const;

export interface ReceiverStateData extends DerivedM1State {
  /**
   * Radio power. boolean. Range: true/false. Updated on user input.
   * Frequency mapping: none.
   */
  power: boolean;
  /**
   * Game_Dial position. number, Game_Dial kHz, integer in [600, 1600] (1 kHz step).
   * Default 820 (off-band). Updated on user input; DSP on commit.
   * Frequency mapping: Tuning_Mapper to the scaled band-pass centre in Hz (not a real RF frequency).
   */
  tuningKhz: number;
  /**
   * Playback gain. number, linear, [0, 1]. Default 0.5. Updated on user input.
   * Frequency mapping: none (playback gain only, not receiver DSP).
   */
  volume: number;
  /**
   * RF_Filter setting. "wide" | "medium" | "narrow". Default "wide". Updated on user input; DSP on commit.
   * Frequency mapping: each value selects one scaled `bpfBandwidthHz` (14000 / 5000 / 3000 Hz nominal).
   */
  rfBandwidthSetting: RfBandwidthSetting;
  /**
   * Antenna angle. number, degrees, [0, 180) (callers wrap before setting). Default 0.
   * Updated on user input; DSP on commit. Frequency mapping: none.
   */
  antennaAngleDeg: number;
  /**
   * Service_Mode flag. boolean. Default false. Updated on user input.
   * Frequency mapping: none (selects the Service_Test_Signal as input).
   */
  serviceMode: boolean;
  /**
   * Detector selection. "ideal" (Milestone 1 rectifier) | "rc" (RC_Detector). Default "ideal".
   * Set to "rc" by the Story_Director when Task D is entered, then latched. Frequency mapping: none.
   */
  detectorMode: DetectorMode;
  /**
   * RC detector time constant. number, microseconds, [20, 2000]. Default 1000.
   * Read only while `detectorMode === "rc"`. Updated on user input; DSP on commit.
   * Frequency mapping: none.
   */
  detectorTauUs: number;
  /**
   * Audio low-pass cutoff. number, Hz, [1200, 6000]. Default 6000.
   * Updated on user input; DSP on commit. Frequency mapping: post-detector audio Hz (not scaled RF).
   */
  audioLpfCutoffHz: number;
}

export type ControlPatch = Partial<Pick<ReceiverStateData, (typeof CONTROL_KEYS)[number]>>;

export interface ReceiverState {
  get(): Readonly<ReceiverStateData>;
  /** Throws RangeError on an invalid merged state; state stays unchanged. */
  set(patch: ControlPatch): void;
  /** Returns an unsubscribe function. */
  subscribe(fn: (s: Readonly<ReceiverStateData>) => void): () => void;
}

/**
 * Derives the four Milestone 1 fields from the controls. Pure; no Web Audio.
 * `bpfBandwidthHz` and `bpfSections` come from `RF_FILTER_TABLE` (rfFilter.ts); the bandwidth is
 * the effective one, clamped so both edges stay inside [500, 23500] Hz.
 */
export function deriveM1State(
  s: Pick<ReceiverStateData, "tuningKhz" | "rfBandwidthSetting" | "volume">,
): DerivedM1State {
  const { centreHz } = mapDialToScaled(s.tuningKhz);
  const rf = rfFilterParams(centreHz, s.rfBandwidthSetting);
  return {
    bpfCenterHz: centreHz,
    bpfBandwidthHz: rf.bandwidthHz,
    bpfSections: rf.sections,
    outputGain: s.volume,
  };
}

// ---------------------------------------------------------------------------

type Controls = Pick<ReceiverStateData, (typeof CONTROL_KEYS)[number]>;

export const RECEIVER_CONTROL_DEFAULTS: Readonly<Controls> = Object.freeze({
  power: false,
  tuningKhz: 820,
  volume: 0.5,
  rfBandwidthSetting: "wide",
  antennaAngleDeg: 0,
  serviceMode: false,
  detectorMode: "ideal",
  detectorTauUs: 1000,
  audioLpfCutoffHz: 6000,
});

function withDerived(c: Controls): ReceiverStateData {
  return { ...deriveM1State(c), ...c };
}

export const RECEIVER_STATE_DEFAULTS: Readonly<ReceiverStateData> = Object.freeze(
  withDerived({ ...RECEIVER_CONTROL_DEFAULTS }),
);

function inRange(v: unknown, min: number, max: number): boolean {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}

function validate(c: Controls): void {
  const r = STATE_RANGES;
  if (typeof c.power !== "boolean") throw new RangeError(`power must be a boolean, got ${String(c.power)}`);
  if (typeof c.serviceMode !== "boolean") {
    throw new RangeError(`serviceMode must be a boolean, got ${String(c.serviceMode)}`);
  }
  if (!inRange(c.tuningKhz, r.tuningKhz.min, r.tuningKhz.max) || !Number.isInteger(c.tuningKhz / r.tuningKhz.step)) {
    throw new RangeError(
      `tuningKhz must be a multiple of ${r.tuningKhz.step} in [${r.tuningKhz.min}, ${r.tuningKhz.max}], got ${c.tuningKhz}`,
    );
  }
  if (!inRange(c.volume, r.volume.min, r.volume.max)) {
    throw new RangeError(`volume must be finite and in [0, 1], got ${c.volume}`);
  }
  if (c.rfBandwidthSetting !== "wide" && c.rfBandwidthSetting !== "medium" && c.rfBandwidthSetting !== "narrow") {
    throw new RangeError(`rfBandwidthSetting must be "wide", "medium" or "narrow", got ${String(c.rfBandwidthSetting)}`);
  }
  if (!inRange(c.antennaAngleDeg, r.antennaAngleDeg.min, r.antennaAngleDeg.maxExclusive) || c.antennaAngleDeg >= r.antennaAngleDeg.maxExclusive) {
    throw new RangeError(`antennaAngleDeg must be finite and in [0, 180), got ${c.antennaAngleDeg}`);
  }
  if (c.detectorMode !== "ideal" && c.detectorMode !== "rc") {
    throw new RangeError(`detectorMode must be "ideal" or "rc", got ${String(c.detectorMode)}`);
  }
  if (!inRange(c.detectorTauUs, r.detectorTauUs.min, r.detectorTauUs.max)) {
    throw new RangeError(`detectorTauUs must be finite and in [20, 2000], got ${c.detectorTauUs}`);
  }
  if (!inRange(c.audioLpfCutoffHz, r.audioLpfCutoffHz.min, r.audioLpfCutoffHz.max)) {
    throw new RangeError(`audioLpfCutoffHz must be finite and in [1200, 6000], got ${c.audioLpfCutoffHz}`);
  }
}

/** Builds a candidate from the known control keys only; unknown (and derived) keys are ignored. */
function merge(base: Readonly<ReceiverStateData>, patch: ControlPatch): Controls {
  const out: Record<string, unknown> = {};
  for (const key of CONTROL_KEYS) out[key] = base[key];
  for (const key of CONTROL_KEYS) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) out[key] = patch[key];
  }
  return out as unknown as Controls;
}

export function createReceiverState(init?: ControlPatch): ReceiverState {
  let current: Readonly<ReceiverStateData> = Object.freeze({ ...RECEIVER_STATE_DEFAULTS });
  if (init) {
    const candidate = merge(current, init);
    validate(candidate);
    current = Object.freeze(withDerived(candidate));
  }
  const subscribers = new Set<(s: Readonly<ReceiverStateData>) => void>();

  return {
    get: () => current,
    set(patch) {
      const candidate = merge(current, patch);
      validate(candidate);
      current = Object.freeze(withDerived(candidate));
      // Iterate a snapshot; a throwing subscriber must not stop the others (Req 2.8).
      for (const fn of [...subscribers]) {
        try {
          fn(current);
        } catch {
          // Isolated on purpose: the state change already committed.
        }
      }
    },
    subscribe(fn) {
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
      };
    },
  };
}
