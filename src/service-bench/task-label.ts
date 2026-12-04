import type { TaskResult } from "../receiver";

const reasons: Record<string, string> = {
  confirming: "Confirming",
  offStation: "Tune to Station A",
  notServiceMode: "Select the service context",
  notRcMode: "Select RC mode",
  levelLoss: "Signal level too low",
  fidelityLoss: "Voice detail lost",
  interference: "Nearby whistle too strong",
  tooSmallWeak: "Detector output too weak",
  tooLargeClipping: "Envelope tracking error",
  broadcastDistorted: "Broadcast check failed",
  tooMuchHiss: "Hiss remains",
  tooDull: "Voice is too dull",
  unavailable: "Measurement unavailable",
  powerOff: "Receiver off",
};

export function taskLabel(result: TaskResult | undefined) {
  if (!result) return "Unavailable";
  if (result.status === "PASS") return "PASS";
  return reasons[result.reasonKey.split(".")[1]] ?? result.reasonKey;
}
