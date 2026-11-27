import { mountStorybook } from "./player";
import { scenes } from "./scenes";
import "./preview.css";

const player = mountStorybook({ assetAudio: true });
const list = document.querySelector("#storybook-scenes")!;

function readScene(scene: typeof scenes[number]) {
  return player.showCutscene({ id: scene.id, captionId: scene.panels[0].captionId });
}

for (const scene of scenes) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = scene.title;
  button.addEventListener("click", () => { void readScene(scene); });
  item.append(button);
  list.append(item);
}

document.querySelector("#read-storybook")!.addEventListener("click", async () => {
  for (const scene of scenes) {
    if (await readScene(scene) !== "finished") break;
  }
});
document.querySelector("#recording-photo")!.addEventListener("click", () => { void player.openRecordingPhoto(); });
