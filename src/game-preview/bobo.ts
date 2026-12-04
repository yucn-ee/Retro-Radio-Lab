import spriteBounds from "./assets/bobo/optimized/sprites.json";
import curious from "./assets/bobo/optimized/curious.webp";
import happy from "./assets/bobo/optimized/happy.webp";
import idle from "./assets/bobo/optimized/idle.webp";
import listening from "./assets/bobo/optimized/listening.webp";
import resting from "./assets/bobo/optimized/resting.webp";
import sad from "./assets/bobo/optimized/sad.webp";
import sleeping from "./assets/bobo/optimized/sleeping.webp";
import surprised from "./assets/bobo/optimized/surprised.webp";
import { getElement } from "./dom";
import type { ChapterId } from "./story";

const sprites = { idle, curious, listening, happy, surprised, sleeping, sad, resting };
type Pose = keyof typeof sprites;
type Scene = ChapterId | "free" | undefined;

const spriteHeights: Record<Pose, number> = {
  idle: 122,
  curious: 122,
  listening: 117,
  happy: 125,
  surprised: 120,
  sad: 112,
  resting: 78,
  sleeping: 80,
};

const slotWidth = 176;
const slotHeight = 156;
const poseSequences: Partial<Record<ChapterId | "free", readonly (readonly [number, Pose])[]>> = {
  free: [[0, "idle"]],
  bobo: [[0, "surprised"], [1150, "curious"], [3950, "listening"]],
  broadcast: [[0, "listening"], [2900, "sad"], [6300, "resting"]],
  ending: [[0, "sleeping"]],
};

function mountActor(button: HTMLButtonElement) {
  const motion = document.createElement("span");
  motion.className = "bobo-motion";
  motion.setAttribute("aria-hidden", "true");
  button.append(motion);

  for (const pose of Object.keys(sprites) as Pose[]) {
    const { crop, outlineHeight, anchor } = spriteBounds[pose];
    const image = new Image();
    const scale = spriteHeights[pose] / outlineHeight;
    image.alt = "";
    image.src = sprites[pose];
    image.decoding = "async";
    image.draggable = false;
    image.dataset.boboSprite = pose;
    image.style.width = `${100 * crop[2] * scale / slotWidth}%`;
    image.style.left = `${50 - 100 * anchor[0] * scale / slotWidth}%`;
    image.style.bottom = `${100 * (anchor[1] - crop[3]) * scale / slotHeight}%`;
    motion.append(image);
  }

  return {
    button,
    paint(pose: Pose | undefined) {
      if (pose) button.dataset.pose = pose;
      else delete button.dataset.pose;
      for (const frame of motion.children) {
        frame.toggleAttribute("data-active", frame.getAttribute("data-bobo-sprite") === pose);
      }
    },
  };
}

export function mountBobo(onGreetingChange: (greeted: boolean) => void, actorIds = ["bobo", "bobo-closeup"]) {
  const actors = actorIds.map((id) => mountActor(getElement(id)));
  const sceneTimers: number[] = [];
  let basePose: Pose | undefined;
  let greetingTimer: number | undefined;
  let presence: "hidden" | "faint" | "visible" | undefined;

  function paint(pose: Pose | undefined) {
    for (const actor of actors) actor.paint(pose);
  }

  function greet() {
    if (!basePose || presence === "faint") return;
    window.clearTimeout(greetingTimer);
    if (basePose !== "sleeping") paint("happy");
    onGreetingChange(true);
    greetingTimer = window.setTimeout(() => {
      greetingTimer = undefined;
      paint(basePose);
      onGreetingChange(false);
    }, 1500);
  }

  for (const { button } of actors) button.addEventListener("click", greet);

  function clearTimers() {
    for (const timer of sceneTimers.splice(0)) window.clearTimeout(timer);
    window.clearTimeout(greetingTimer);
    greetingTimer = undefined;
  }

  return {
    setPresence(next: "hidden" | "faint" | "visible", pose: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8) {
      const poses = ["idle", "curious", "listening", "happy", "surprised", "sleeping", "sad", "resting"] as const;
      const nextPose = next === "hidden" ? undefined : poses[pose - 1];
      if (presence === next && basePose === nextPose) return;
      clearTimers();
      presence = next;
      basePose = nextPose;
      for (const { button } of actors) {
        button.hidden = next === "hidden";
        button.disabled = next === "faint";
        button.toggleAttribute("data-faint", next === "faint");
      }
      paint(basePose);
    },
    show(scene: Scene) {
      clearTimers();

      const sequence = scene ? poseSequences[scene] : undefined;
      basePose = sequence?.[0][1];
      for (const { button } of actors) {
        button.hidden = !sequence;
        button.toggleAttribute("data-arriving", scene === "bobo");
      }
      paint(basePose);
      for (const [delay, pose] of sequence?.slice(1) ?? []) {
        sceneTimers.push(window.setTimeout(() => {
          basePose = pose;
          for (const { button } of actors) button.removeAttribute("data-arriving");
          if (greetingTimer === undefined) paint(pose);
        }, delay));
      }
    },
  };
}
