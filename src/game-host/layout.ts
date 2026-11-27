import workshopMarkup from "../../game-preview.html?raw";
import benchMarkup from "../../service-bench.html?raw";
import { getElement } from "../game-preview/dom";

function button(id: string, label: string) {
  const element = document.createElement("button");
  element.id = id;
  element.type = "button";
  element.className = "ui-button";
  element.textContent = label;
  return element;
}

export function composeGame() {
  // Reuse the shipped layouts. The previews' entry scripts are outside these roots.
  const parser = new DOMParser();
  const workshopDocument = parser.parseFromString(workshopMarkup, "text/html");
  const workshop = workshopDocument.querySelector<HTMLElement>("#workshop")!;
  const bench = parser.parseFromString(benchMarkup, "text/html").querySelector<HTMLElement>("#service-bench")!;
  const host = getElement("game-host");
  const artwork = bench.querySelector(".art-library")!;
  const workshopArt = workshopDocument.querySelector("#workshop-artwork")!;
  workshopArt.querySelector("image")!.id = "host-workshop-art";
  artwork.querySelector("defs")!.append(workshopArt);

  const workshopHeader = workshop.querySelector("header")!;
  const benchHeader = bench.querySelector("header")!;
  const objective = bench.querySelector("#objective-hud")!;
  workshopHeader.querySelector("#objective-hud")!.remove();
  workshopHeader.querySelector("#chapter-announcement")!.remove();
  workshopHeader.querySelector("#recall-note")!.id = "host-recall-note";
  workshop.querySelector("#workshop-notebook")!.id = "host-workshop-notebook";
  workshop.querySelector("#bobo")!.id = "host-bobo";
  workshop.querySelector("#note-reader")!.remove();
  workshop.querySelector("#free-narration")!.remove();
  const closeUp = workshop.querySelector<HTMLElement>("#radio")!;
  closeUp.id = "host-radio";
  closeUp.removeAttribute("data-powered");
  const radioTitle = bench.querySelector<HTMLElement>("#radio-title")!;
  radioTitle.tabIndex = -1;
  closeUp.querySelector("h2")!.remove();
  const stage = closeUp.querySelector(".receiver-stage")!;
  const closeUpActor = stage.querySelector("#bobo-closeup")!;
  const radio = bench.querySelector<HTMLElement>("#radio")!;
  const radioPanel = bench.querySelector("#radio-panel")!;
  stage.replaceChildren(closeUpActor);

  const controls = closeUp.querySelector("#receiver-controls")!;
  const down = controls.querySelector<HTMLButtonElement>("#tune-down")!;
  const up = controls.querySelector<HTMLButtonElement>("#tune-up")!;
  down.id = "host-tune-down";
  up.id = "host-tune-up";
  const frequency = controls.querySelector<HTMLOutputElement>("#frequency-value")!;
  frequency.id = "host-frequency-value";
  const volume = controls.querySelector<HTMLOutputElement>("#volume-value")!;
  volume.id = "host-volume-value";
  controls.querySelector("#receiver-developer")!.textContent = "";
  for (const id of ["power-status", "signal-meter", "tuning-status"]) closeUp.querySelector(`#${id}`)!.remove();

  const reading = workshop.querySelector<HTMLElement>("#story-reading")!;
  for (const id of ["read-farewell", "dialogue-next", "dialogue-toggle"]) reading.querySelector(`#${id}`)!.remove();
  const benchActions = bench.querySelector(".scene-actions")!;
  const restart = workshop.querySelector<HTMLButtonElement>("#back-to-modes")!;
  restart.textContent = "Play again";
  const benchRestart = button("bench-restart", "Play again");
  const openBench = button("open-service-bench", "Service Bench");
  const backWorkshop = button("back-from-bench", "‹ Workshop");
  const openRadio = button("radio-from-bench", "Radio");
  backWorkshop.classList.add("workshop-link");
  benchActions.querySelector(".workshop-link")!.replaceWith(backWorkshop);
  benchActions.append(openRadio, benchRestart);
  (bench.querySelector("#bench-debug") as HTMLElement).hidden = true;
  workshopHeader.querySelector(".scene-actions")!.append(openBench);

  const engineering = document.createElement("p");
  engineering.className = "game-engineering";
  engineering.id = "engineering-status";
  engineering.setAttribute("role", "status");
  const illustrationShortcut = button("storm-illustration", "Read illustration");
  illustrationShortcut.hidden = true;
  reading.querySelector(".reading-tools")!.append(illustrationShortcut);
  const reader = workshop.querySelector("#transcript-reader")!;
  const stormDock = document.createElement("div");
  stormDock.id = "storm-dock";
  const benchFooter = bench.querySelector(".bench-footer")!;
  const benchStory = benchFooter.querySelector<HTMLElement>(".narration")!;
  benchStory.hidden = true;
  const noteReader = bench.querySelector("#note-reader")!;
  const notebookReader = bench.querySelector("#notebook-dialog")!;
  host.append(artwork, workshop, bench, noteReader, notebookReader, reader, stormDock);
  bench.hidden = true;

  down.addEventListener("click", () => getElement<HTMLButtonElement>("tune-down").click());
  up.addEventListener("click", () => getElement<HTMLButtonElement>("tune-up").click());

  return {
    workshop, closeUp, restart, benchRestart, backWorkshop, openRadio, openBench,
    engineering, stormDock, illustrationShortcut, down, up, frequency, volume,
    arrange(atBench: boolean) {
      workshop.hidden = atBench;
      bench.hidden = !atBench;
      if (atBench) {
        radioPanel.prepend(radio);
        benchHeader.prepend(objective);
        benchFooter.prepend(reading);
        benchFooter.append(engineering);
      } else {
        stage.prepend(radio);
        workshopHeader.prepend(objective);
        closeUp.after(reading);
        reading.append(engineering);
      }
      window.scrollTo(0, 0);
    },
  };
}
