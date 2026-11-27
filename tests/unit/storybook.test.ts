import { describe, expect, it } from "vitest";
import { panelSound, photoScene, resolveCutscene, scenes } from "../../src/storybook/scenes";

describe("storybook presentation", () => {
  it("resolves the six director requests to the first authored caption", () => {
    expect(scenes.map(({ id }) => id)).toEqual(["ill1", "ill2", "ill3", "ill4", "ill5", "ill6"]);
    for (const scene of scenes) {
      expect(resolveCutscene({ id: scene.id, captionId: `cap.${scene.id}` })).toEqual({ scene, index: 0 });
    }
    expect(photoScene.id).toBe("ill5");
  });

  it("reuses the storm artwork at an external cut marker and drops voice while keeping rain", () => {
    const first = resolveCutscene({ id: "ill3", captionId: "cap.ill3" });
    const second = resolveCutscene({ id: "ill3", captionId: "cap.ill3.2" });
    const cut = resolveCutscene({ id: "ill3", captionId: "cap.ill3", mode: "storm-cut" });
    expect(cut.scene).toBe(first.scene);
    expect(panelSound(first.scene, first.index)).toEqual({ voice: "vo-nov3-signoff-1", rain: true, tapeClick: false });
    expect(panelSound(second.scene, second.index)).toEqual({ voice: "vo-nov3-signoff-2", rain: true, tapeClick: false });
    expect(panelSound(cut.scene, cut.index)).toEqual({ voice: undefined, rain: true, tapeClick: true });
    expect(cut.scene.panels[cut.index].text).toBe("The voice stops mid-word. Only rain.");
  });
});
