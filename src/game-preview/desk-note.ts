import { onBackdropClick } from "./backdrop-click";
import photograph from "./bobo-1978.webp";
import { getElement } from "./dom";
import { moonlightFrequencyKhz } from "./story";

export function mountDeskNote(onRead: () => void, returnToWorkshop: () => void) {
  const reader = getElement<HTMLDialogElement>("note-reader");
  const front = getElement("note-front");
  const back = getElement("note-photo");
  const flip = getElement<HTMLButtonElement>("flip-note");
  const recall = getElement("recall-note");
  let openedFromReceiver = false;
  getElement("note-frequency").textContent = `— ${moonlightFrequencyKhz} AM`;

  function showPhotograph(show: boolean) {
    front.hidden = show;
    back.hidden = !show;
    flip.textContent = show ? "Read note" : "View photograph";
  }

  const image = document.createElement("img");
  image.loading = "lazy";
  image.decoding = "async";
  image.src = photograph;
  image.alt = "A kitten curled near Granddad’s receiver in the yard.";
  back.prepend(image);
  flip.hidden = false;
  flip.addEventListener("click", () => showPhotograph(back.hidden));

  function open(event: MouseEvent) {
    openedFromReceiver = event.currentTarget === recall;
    showPhotograph(false);
    reader.showModal();
    onRead();
  }

  getElement("desk-note").addEventListener("click", open);
  recall.addEventListener("click", open);
  onBackdropClick(reader, () => {
    reader.close();
    if (openedFromReceiver) returnToWorkshop();
  });
}
