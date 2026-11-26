import type { RadioSettings } from "../game-preview/radio-settings";
import type { ControlPatch, ReceiverState, ReceiverStateData } from "../receiver";

export function readRadioSettings(state: Readonly<ReceiverStateData>): RadioSettings {
  return { frequencyKhz: state.tuningKhz, bandwidth: state.rfBandwidthSetting, volume: state.volume };
}

export function setRadioSettings(store: ReceiverState, settings: Partial<RadioSettings>) {
  const { frequencyKhz, bandwidth, volume } = settings;
  const patch: ControlPatch = {
    ...(frequencyKhz !== undefined && { tuningKhz: frequencyKhz }),
    ...(bandwidth !== undefined && { rfBandwidthSetting: bandwidth }),
    ...(volume !== undefined && { volume }),
  };
  if (Object.keys(patch).length > 0) store.set(patch);
}
