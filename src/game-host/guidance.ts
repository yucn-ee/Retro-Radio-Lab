import type { StoryPresentation } from "./contracts";
import type { StoryDirectorSnapshot } from "../receiver";

/** Reading aids only. The Director and measured task results remain the sole gates. */
export function storyClue(story: StoryPresentation, snapshot?: StoryDirectorSnapshot) {
  switch (story.beat) {
    case "intro": return "Granddad’s notebook is open on the desk. His repair record may help you find the station. Then switch on the radio.";
    case "static": return "Turn the dial and watch the Tuned light. Service Bench shows the carrier; Notebook → Frequency Tuning explains the two scales.";
    case "listener": return "Greet the little cat while the station plays. Open Granddad’s notebook and turn the photograph over.";
    case "storm":
      if (snapshot?.stormStage === "tape") return "Choose Play the recording to hear Granddad’s November 3, 1978 recording from the night of the storm. You can return to the desk while it plays.";
      if (snapshot?.stormStage === "aftermath") return "Open the notebook, then read the back of the cassette case. When you are ready, Continue to help Bobo hear the end.";
      return "Compare the bandwidth buttons and listen to the same voice each time. Keep the voice clear while reducing the nearby whistle. Fresh measurements tell you when to Continue.";
    case "wait":
      if (snapshot?.waitPhase === "companionship" || snapshot?.waitPhase === "complete") return "Keep the station tuned and stay beside Bobo.";
      if (snapshot?.taskStep === "intro" || snapshot?.recheck === "needed") return "Choose Begin calibration when you are ready. The service controls unlock for this step.";
      if (snapshot?.waitPhase === "E") return "Adjust Audio LPF to balance hiss and clear speech. Follow the analyzer’s fresh reading; then choose Continue. Notebook → Audio Low-pass Filtering has the guide.";
      return "Adjust Detector RC. Judge the smooth, post-chain trace and its level. Notebook → RC Time Constant explains the logarithmic knob.";
    case "farewell": return "Listen to the calibrated recording, or open Transcript and finish reading. Controls and the notebook remain available.";
    case "ending": return "Switch the receiver off and watch Bobo. You can revisit the notebook before playing again.";
  }
}
