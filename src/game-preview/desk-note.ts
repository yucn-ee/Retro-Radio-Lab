import { onBackdropClick } from "./backdrop-click";
import photograph from "./bobo-1978.webp";
import { getElement } from "./dom";
import { moonlightFrequencyKhz } from "./story";

export function mountDeskNote(onRead: (side: "front" | "back") => void, additionalOpeners: readonly string[] = [], available = () => true, photoAvailable = () => true) {
  const reader = getElement<HTMLDialogElement>("note-reader");
  const front = getElement("note-front");
  const photo = getElement("note-photo");
  const flip = getElement<HTMLButtonElement>("flip-note");
  const back = getElement<HTMLButtonElement>("dismiss-note");
  const title = getElement("note-title");
  getElement("note-frequency").textContent = `— ${moonlightFrequencyKhz} AM`;

  function showPhotograph(show: boolean) {
    front.hidden = show;
    flip.hidden = show || !photoAvailable();
    photo.hidden = !show;
    title.textContent = show ? "Granddad’s photograph" : "Granddad’s notebook";
    back.textContent = show ? "‹ Notebook" : "‹ Back";
  }

  function goBack() {
    if (photo.hidden) reader.close();
    else {
      showPhotograph(false);
      flip.focus({ preventScroll: true });
    }
  }

  const image = document.createElement("img");
  image.loading = "lazy";
  image.decoding = "async";
  image.src = photograph;
  image.alt = "A kitten curled near Granddad’s receiver in the yard.";
  photo.prepend(image);

  flip.addEventListener("click", () => {
    if (!photoAvailable()) return;
    showPhotograph(true);
    back.focus({ preventScroll: true });
    onRead("back");
  });
  back.addEventListener("click", goBack);
  reader.addEventListener("cancel", (event) => {
    event.preventDefault();
    reader.close();
  });

  function open() {
    if (reader.open || !available()) return;
    showPhotograph(false);
    reader.showModal();
    onRead("front");
  }

  getElement("workshop-notebook").addEventListener("click", open);
  getElement("recall-note").addEventListener("click", open);
  for (const id of additionalOpeners) getElement(id).addEventListener("click", open);
  onBackdropClick(reader, () => reader.close());

  return {
    refreshAvailability() {
      flip.disabled = !photoAvailable();
      flip.hidden = !photo.hidden || !photoAvailable();
      if (!photoAvailable() && !photo.hidden) showPhotograph(false);
      if (!available() && reader.open) reader.close();
    },
  };
}
