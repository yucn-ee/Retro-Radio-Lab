import { getElement } from "./dom";

const files = import.meta.glob<string>("./assets/v2/*.png", { eager: true, import: "default", query: "?url" });

export function mountIllustrations() {
  const workshop = getElement<HTMLImageElement>("workshop-art");
  const workshopStatus = getElement("workshop-art-status");
  const workshopUrl = files["./assets/v2/workshop_bg.png"];
  if (workshopUrl) {
    workshop.addEventListener("load", () => {
      workshop.hidden = false;
      workshopStatus.hidden = true;
    }, { once: true });
    workshop.addEventListener("error", () => {
      workshopStatus.textContent = "Unable to read workshop_bg.png.";
    }, { once: true });
    workshop.src = workshopUrl;
  } else {
    workshopStatus.textContent = "Workshop illustration unavailable · workshop_bg.png";
  }

  const radio = document.querySelector<SVGSVGElement>("#radio-art");
  if (!radio) throw new Error("Game preview is missing #radio-art");
  const radioStatus = getElement("radio-art-status");
  const radioUrl = files["./assets/v2/radio_static.png"];
  if (!radioUrl) {
    radioStatus.textContent = "Receiver illustration unavailable · radio_static.png";
    return;
  }

  const source = new Image();
  source.addEventListener("load", () => {
    if (source.naturalWidth !== 1672 || source.naturalHeight !== 941) {
      radioStatus.textContent = "radio_static.png must use the 1672 × 941 design canvas.";
      return;
    }
    radio.querySelector("image")?.setAttribute("href", radioUrl);
    radio.removeAttribute("hidden");
    radioStatus.textContent = "Illustration preview · Printed scale and layer placement pending verification.";
  }, { once: true });
  source.addEventListener("error", () => {
    radioStatus.textContent = "Unable to read radio_static.png.";
  }, { once: true });
  source.src = radioUrl;
}
