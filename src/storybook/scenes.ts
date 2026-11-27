type Panel = {
  readonly captionId: `cap.ill${number}${string}`;
  readonly speaker?: "Moonlight Radio" | "Granddad’s notebook" | "Granddad’s note" | "You" | "Bobo";
  readonly text: string;
  readonly voice?: "vo-nov3-signoff-1" | "vo-nov3-signoff-2";
};

type Scene = {
  readonly id: `ill${number}`;
  readonly title: string;
  readonly artwork: string;
  readonly alt: string;
  readonly panels: readonly Panel[];
};

export const scenes = [
  {
    id: "ill1", title: "The First Encounter", artwork: "story-ill-1-yard-kitten",
    alt: "A stray kitten sleeps beside the portable radio in the salvage yard.",
    panels: [
      { captionId: "cap.ill1", speaker: "Granddad’s notebook", text: "The yard, Oct. ’78. Sleeps by the old portable every night. Nobody’s cat." },
    ],
  },
  {
    id: "ill2", title: "The Listener", artwork: "story-ill-2-stars-listening",
    alt: "The kitten listens to the portable radio under the stars.",
    panels: [
      { captionId: "cap.ill2", speaker: "Moonlight Radio", text: "Good night. Sleep warm. I’ll be here tomorrow." },
    ],
  },
  {
    id: "ill3", title: "The Storm", artwork: "story-ill-3-storm-waiting",
    alt: "On the storm night the kitten waits beside the radio in the rain.",
    panels: [
      { captionId: "cap.ill3", speaker: "Moonlight Radio", voice: "vo-nov3-signoff-1", text: "It’s coming down hard out there tonight. If you can hear the rain on your roof, count yourself lucky to have a roof." },
      { captionId: "cap.ill3.2", speaker: "Moonlight Radio", voice: "vo-nov3-signoff-2", text: "Stay in. Stay warm. And before I go, I say it every night, so here it is — good n—" },
      { captionId: "cap.ill3.cut", text: "The voice stops mid-word. Only rain." },
    ],
  },
  {
    id: "ill4", title: "The Morning After", artwork: "story-ill-4-morning-ghost",
    alt: "After the rain, the kitten’s ghost is beside the old radio.",
    panels: [
      { captionId: "cap.ill4", speaker: "Granddad’s note", text: "Nov. 4. The storm took the station off the air last night. Found the kitten by the radio this morning." },
      { captionId: "cap.ill4.2", speaker: "Granddad’s note", text: "Too late. Brought the radio home. It won’t play. — W." },
      { captionId: "cap.ill4.3", speaker: "You", text: "It never heard the end." },
    ],
  },
  {
    id: "ill5", title: "Grandpa’s Recording", artwork: "story-ill-5-workbench",
    alt: "Granddad’s recording equipment and tape deck at his workbench.",
    panels: [
      { captionId: "cap.ill5", text: "Under the hiss, a click. The deck is recording again." },
    ],
  },
  {
    id: "ill6", title: "Home", artwork: "story-ill-6-home",
    alt: "Bobo sleeps on Granddad’s stool under the lamp in today’s workshop.",
    panels: [
      { captionId: "cap.ill6", text: "The dial goes dark. Bobo is still there." },
      { captionId: "cap.ill6.2", speaker: "Bobo", text: "Bobo walks to the lamp, turns around twice, and curls up on Granddad’s stool." },
      { captionId: "cap.ill6.3", speaker: "You", text: "Okay. You can stay. I’ll leave the lamp on." },
      { captionId: "cap.ill6.4", text: "Good night, Bobo." },
    ],
  },
] as const satisfies readonly Scene[];

export type SceneId = typeof scenes[number]["id"];
export type CutsceneRequest = Readonly<{
  id: SceneId;
  captionId: string;
  mode?: "storm-cut";
}>;
export type CutsceneOutcome = "finished" | "skipped" | "interrupted";

export const photoScene = scenes[4];

export function resolveCutscene(request: CutsceneRequest): { scene: Scene; index: number } {
  const scene: Scene = scenes.find(({ id }) => id === request.id)!;
  const captionId = scene.id === "ill3" && request.mode === "storm-cut" ? "cap.ill3.cut" : request.captionId;
  return { scene, index: Math.max(0, scene.panels.findIndex((panel) => panel.captionId === captionId)) };
}

export function panelSound(scene: Scene, index: number) {
  const panel = scene.panels[index];
  return {
    voice: panel.voice,
    rain: scene.id === "ill3",
    tapeClick: panel.captionId === "cap.ill3.cut",
  };
}
