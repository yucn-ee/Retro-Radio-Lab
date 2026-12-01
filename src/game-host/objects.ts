import { getElement } from "../game-preview/dom";
import { onBackdropClick } from "../game-preview/backdrop-click";
import type { BroadcastCue, GameEvent } from "./contracts";
import { recordedTranscript } from "./media-library";

const signoffs: Record<BroadcastCue, readonly string[]> = {
  "vo.nov3.signoff": [
    "It’s coming down hard out there tonight. If you can hear the rain on your roof, count yourself lucky to have a roof.",
    "Stay in. Stay warm. And before I go, I say it every night, so here it is — good n—",
    "[The voice stops mid-word. Only rain.]",
  ],
  "vo.nov4.signoff": [
    "Good evening. Or good morning, depending on where you are. This is Moonlight Radio, ten-eighty.",
    "Last night the storm took us off the air before I could finish.",
    "I kept thinking about whoever was still listening when we went quiet.",
    "So if you waited up last night… if you’re out there alone, curled up somewhere cold —",
    "this one is for you. Both nights’ worth.",
    "Good night. Sleep warm. I’ll be here tomorrow.",
  ],
};

export function mountGameObjects(emit: (event: GameEvent) => void) {
  const note = getElement<HTMLDialogElement>("note-reader");
  const caseButton = document.createElement("button");
  caseButton.type = "button";
  caseButton.className = "ui-button";
  caseButton.textContent = "Read cassette case";
  caseButton.hidden = true;
  getElement("dismiss-note").before(caseButton);
  const cassette = document.createElement("dialog");
  cassette.className = "note-reader";
  cassette.setAttribute("aria-label", "Cassette case");
  cassette.innerHTML = `
    <div class="note-paper">
      <h2>Cassette case</h2>
      <p class="note-ink" data-front>NOV 3 / NOV 4, 1978.</p>
      <p data-back hidden>Nov. 4. The storm took the station off the air last night. Found the kitten by the radio this morning. Too late. Brought the radio home. It won’t play. — W.</p>
    </div>
    <div class="note-actions">
      <button class="ui-button" type="button" data-flip>Turn over</button>
      <form method="dialog"><button class="ui-button" type="submit">‹ Back</button></form>
    </div>`;
  document.body.append(cassette);
  const front = cassette.querySelector<HTMLElement>("[data-front]")!;
  const back = cassette.querySelector<HTMLElement>("[data-back]")!;
  const flip = cassette.querySelector<HTMLButtonElement>("[data-flip]")!;

  caseButton.addEventListener("click", () => {
    note.close();
    front.hidden = false;
    back.hidden = true;
    flip.textContent = "Turn over";
    cassette.showModal();
    emit({ type: "object.opened", id: "cassette-case", side: "front" });
  });
  flip.addEventListener("click", () => {
    front.hidden = !front.hidden;
    back.hidden = !front.hidden;
    flip.textContent = front.hidden ? "Turn to front" : "Turn over";
    emit({ type: "object.opened", id: "cassette-case", side: front.hidden ? "back" : "front" });
  });
  onBackdropClick(cassette, () => cassette.close());
  note.addEventListener("close", () => { if (!note.open) emit({ type: "object.closed", id: "desk-note" }); });
  cassette.addEventListener("close", () => { if (!cassette.open) emit({ type: "object.closed", id: "cassette-case" }); });

  const transcript = getElement<HTMLDialogElement>("transcript-reader");
  const copy = getElement("transcript-copy");
  const transcriptOpen = getElement<HTMLButtonElement>("transcript-open");
  const read = document.createElement("button");
  read.className = "text-action";
  read.type = "button";
  read.textContent = "Finish reading";
  let offered: BroadcastCue | undefined;
  let reading: BroadcastCue | undefined;
  let completed = false;

  function done() {
    if (!transcript.open || !reading || completed) return;
    completed = true;
    const cueId = reading;
    transcript.close();
    emit({ type: "transcript.completed", cueId });
  }

  read.addEventListener("click", done);
  transcriptOpen.addEventListener("click", () => {
    if (!offered || transcript.open) return;
    reading = offered;
    const cueId = reading;
    completed = false;
    getElement("transcript-title").textContent = cueId === "vo.nov3.signoff" ? "The Nov. 3 sign-off" : "The farewell broadcast";
    const paragraphs = recordedTranscript(cueId) ?? signoffs[cueId];
    copy.replaceChildren(...paragraphs.map((line) => {
      const paragraph = document.createElement("p");
      paragraph.className = "line";
      paragraph.textContent = line;
      return paragraph;
    }), read);
    transcript.showModal();
    copy.scrollTop = 0;
    emit({ type: "transcript.opened", cueId });
  });
  onBackdropClick(transcript, () => transcript.close());

  return {
    present(cassetteAvailable: boolean, cue?: BroadcastCue) {
      caseButton.hidden = !cassetteAvailable;
      transcriptOpen.hidden = !cue;
      offered = cue;
    },
    close() {
      reading = undefined;
      cassette.close();
      note.close();
      transcript.close();
      getElement<HTMLDialogElement>("notebook-sticky-reader").close();
      getElement<HTMLDialogElement>("notebook-dialog").close();
    },
  };
}
