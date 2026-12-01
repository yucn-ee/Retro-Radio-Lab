import type { StoryPresentation } from "./contracts";
import type { StoryDirectorSnapshot } from "../receiver";

/** Reading aids only. The Director and measured task results remain the sole gates. */
export function storyClue(story: StoryPresentation, snapshot?: StoryDirectorSnapshot) {
  switch (story.beat) {
    case "intro": return "Inspect the radio on the desk. Its power button is on the front.";
    case "static": return "Turn the dial and watch the Tuned light. Service Bench shows the carrier; Notebook → Frequency Tuning explains the two scales.";
    case "listener": return "Greet the little cat while the station plays. Open Granddad’s notebook and turn the photograph over.";
    case "storm": return "Compare the filter buttons at Service Bench. Keep the voice as you remove the whistle. After the tape cuts, read the cassette case in the notebook.";
    case "wait":
      if (snapshot?.waitPhase === "companionship" || snapshot?.waitPhase === "complete") return "Keep the station tuned and stay beside Bobo.";
      if (snapshot?.taskStep === "intro" || snapshot?.recheck === "needed") return "Choose Begin calibration when you are ready. The service controls unlock for this step.";
      if (snapshot?.waitPhase === "E") return "Adjust Audio LPF to balance hiss and clear speech. Follow the analyzer’s fresh reading; then choose Continue. Notebook → Audio Low-pass Filtering has the guide.";
      return "Adjust Detector RC. Judge the smooth, post-chain trace and its level. Notebook → RC Time Constant explains the logarithmic knob.";
    case "farewell": return "Listen to the calibrated recording, or open Transcript and finish reading. Controls and the notebook remain available.";
    case "ending": return "Switch the receiver off and watch Bobo. You can revisit the notebook before playing again.";
  }
}
