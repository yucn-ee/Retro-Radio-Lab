import { getElement } from "./dom";
import { moonlightFrequencyKhz } from "./story";

interface KittenPhotograph {
  readonly src: string;
  readonly alt: string;
}

export function mountDeskNote(onRead: () => void, photograph?: KittenPhotograph) {
  const reader = getElement<HTMLDialogElement>("note-reader");
  const front = getElement("note-front");
  const back = getElement("note-photo");
  const flip = getElement<HTMLButtonElement>("flip-note");
  getElement("note-clue").textContent = `Moonlight Radio — ${moonlightFrequencyKhz} AM`;

  function showPhotograph(show: boolean) {
    front.hidden = show;
    back.hidden = !show;
    flip.textContent = show ? "Read note" : "View photograph";
  }

  if (photograph) {
    const image = document.createElement("img");
    image.loading = "lazy";
    image.decoding = "async";
    image.src = photograph.src;
    image.alt = photograph.alt;
    back.prepend(image);
    flip.hidden = false;
    flip.addEventListener("click", () => showPhotograph(back.hidden));
  }

  function open() {
    showPhotograph(false);
    reader.showModal();
    onRead();
  }

  getElement("desk-note").addEventListener("click", open);
  getElement("recall-note").addEventListener("click", open);
}
