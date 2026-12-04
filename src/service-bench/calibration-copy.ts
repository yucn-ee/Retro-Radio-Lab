import type { CalibrationHint } from "../receiver";
const copy: Record<string, string> = {
  "hold": "This setting is clear. Keep it steady, then continue.",
  "confirming": "Keep the controls still for another check.",
  "noResult": "Make an adjustment and wait for a fresh reading.",
  "stale": "The controls changed. Wait for the new reading.",
  "unknownReason": "Compare the traces, then adjust gently.",
  "measurementUnavailable": "This reading is unavailable. Keep the receiver on and try again.",
  "powerOn": "Switch the receiver on to take a reading.",
  "B.search": "Sweep the dial to find a station. Watch the search cursor and Tuned light.",
  "B.onStation": "The carrier is centred. Keep the dial still.",
  "B.increase": "Turn the tuning dial a little higher.", "B.decrease": "Turn the tuning dial a little lower.",
  "C.search": "Find the station before comparing the filter settings.",
  "C.adjust": "Compare bandwidth settings. Keep the voice clear while reducing the whistle.",
  "C.increase": "Try a wider bandwidth to keep more of the voice.", "C.decrease": "Try a narrower bandwidth to reduce the whistle.",
  "D.adjust": "Adjust Detector RC gently. Compare the post-chain trace with its reference.",
  "D.notServiceMode": "Begin detector calibration at the Service Bench.",
  "D.increase": "Increase Detector RC slightly to restore the output level.",
  "D.decrease": "Reduce Detector RC slightly to follow the voice more closely.",
  "E.adjust": "Adjust Audio LPF gently. Balance clear speech with less hiss.",
  "E.notRcMode": "Begin audio calibration at the Service Bench.", "E.search": "Return to the station before judging the audio.",
  "E.increase": "Raise Audio LPF slightly to preserve the voice.", "E.decrease": "Lower Audio LPF slightly to reduce the hiss.",
};
export function calibrationCopy(hint: CalibrationHint) {
  return copy[hint.messageKey.replace("calibrationHint.", "")] ?? copy.unknownReason;
}
