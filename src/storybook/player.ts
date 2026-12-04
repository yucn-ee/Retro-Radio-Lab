import { artworkUrl, audioUrl } from "./media";
import { panelSound, photoScene, resolveCutscene, type CutsceneOutcome, type CutsceneRequest } from "./scenes";
import { channels, createStorybookSound } from "./sound";
import { recordedTranscript } from "../game-host/media-library";
import "./player.css";

type Cutscene = ReturnType<typeof resolveCutscene>;

export function mountStorybook({ assetAudio = false, stormDock, onRadioListen }: {
  assetAudio?: boolean; stormDock?: HTMLElement;
  /** ill2: the player chose Listen. The owner starts the program and reports its phases via setRadioState. */
  onRadioListen?: () => void;
} = {}) {
  const dialog = document.createElement("dialog");
  dialog.className = "storybook-player";
  dialog.innerHTML = `
    <section class="storybook-page">
      <header class="storybook-heading">
        <h2></h2>
        <span data-progress></span>
      </header>
      <figure class="storybook-art">
        <img decoding="async" hidden>
        <div class="storybook-placeholder" role="img">
          <span aria-hidden="true" class="storybook-placeholder-mark"></span>
          <span data-placeholder></span>
        </div>
      </figure>
      <div class="storybook-panel" aria-live="polite" aria-atomic="true">
        <p data-speaker></p>
        <p data-caption></p>
      </div>
      <footer class="storybook-actions">
        <div class="storybook-sound" hidden>
          <button type="button" data-sound aria-label="Storybook audio" aria-pressed="false">Enable audio</button>
          <details>
            <summary>Tracks</summary>
            <fieldset aria-label="Audio tracks">
              <label><input type="checkbox" value="music" checked> Music</label>
              <label><input type="checkbox" value="voice" checked> Radio voice</label>
              <label><input type="checkbox" value="ambience" checked> Ambience</label>
            </fieldset>
          </details>
          <span role="status" data-sound-status></span>
        </div>
        <div class="storybook-turn">
          <button type="button" data-return-bench hidden>Return to controls</button>
          <button type="button" data-skip>Skip scene</button>
          <button type="button" data-continue>Continue</button>
        </div>
      </footer>
    </section>`;
  document.body.append(dialog);

  const heading = dialog.querySelector("h2")!;
  const progress = dialog.querySelector<HTMLElement>("[data-progress]")!;
  const art = dialog.querySelector<HTMLElement>(".storybook-art")!;
  const image = art.querySelector("img")!;
  const placeholder = art.querySelector<HTMLElement>(".storybook-placeholder")!;
  const placeholderLabel = placeholder.querySelector<HTMLElement>("[data-placeholder]")!;
  const panel = dialog.querySelector<HTMLElement>(".storybook-panel")!;
  const speaker = panel.querySelector<HTMLElement>("[data-speaker]")!;
  const caption = panel.querySelector<HTMLElement>("[data-caption]")!;
  const skip = dialog.querySelector<HTMLButtonElement>("[data-skip]")!;
  const next = dialog.querySelector<HTMLButtonElement>("[data-continue]")!;
  const returnBench = dialog.querySelector<HTMLButtonElement>("[data-return-bench]")!;
  let returnFocus: HTMLElement | null = null;
  const isStorm = () => active?.scene.id === "ill3" && !active.photo && !!stormDock;
  function readStorm() {
    if (!isStorm()) return;
    if (!dialog.open) dialog.showModal();
    next.focus({ preventScroll: true });
  }
  function backToControls() {
    if (!isStorm()) return;
    // Reading visibility is local UI state. The Director's pending outcome stays untouched.
    dialog.close();
    (document.getElementById("storm-illustration") ?? returnFocus)?.focus({ preventScroll: true });
  }
  returnBench.addEventListener("click", backToControls);
  const soundControl = dialog.querySelector<HTMLElement>(".storybook-sound")!;
  const audioToggle = soundControl.querySelector<HTMLButtonElement>("[data-sound]")!;
  const audioStatus = soundControl.querySelector<HTMLElement>("[data-sound-status]")!;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let active: (Cutscene & { photo: boolean }) | null = null;
  // "ready": the story text is shown and the recording waits for the player's Listen.
  let radioState: "ready" | "preparing" | "playing" | "ended" | "stopped" | "unavailable" | undefined;
  let radioCaption: { scene: "ill2" | "ill3"; text: string } | undefined;
  let pending: { promise: Promise<CutsceneOutcome>; resolve: (outcome: CutsceneOutcome) => void } | null = null;

  const sound = assetAudio ? createStorybookSound((finishedUrl) => {
    if (!active || active.photo || active.scene.id !== "ill3") return;
    const panel = active.scene.panels[active.index];
    if (!panel.voice || new URL(audioUrl(panel.voice) ?? "", document.baseURI).href !== finishedUrl) return;
    // A supplied voice segment owns its end marker. Manual paging is always available.
    advance();
  }, () => {
    if (!sound) return;
    audioToggle.setAttribute("aria-pressed", String(sound.enabled));
    audioToggle.textContent = sound.enabled ? "Mute audio" : "Enable audio";
    audioStatus.textContent = sound.status;
  }) : null;

  audioToggle.addEventListener("click", () => sound?.toggle());
  for (const channel of channels) {
    const input = soundControl.querySelector<HTMLInputElement>(`input[value="${channel}"]`)!;
    input.addEventListener("change", () => sound?.setChannel(channel, input.checked));
  }

  function showPlaceholder() {
    image.hidden = true;
    placeholder.hidden = false;
  }

  image.addEventListener("load", () => {
    image.hidden = false;
    placeholder.hidden = true;
  });
  image.addEventListener("error", () => {
    showPlaceholder();
    // A supplied but broken asset must release the formal reading gate.
    if (active && pending) finish("skipped");
  });

  function paint(animate = true) {
    if (!active) return;
    const { scene, index, photo } = active;
    const current = scene.panels[index];
    const listening = scene.id === "ill2" && (radioState === "preparing" || radioState === "playing");
    const effects = panelSound(scene, index);
    dialog.toggleAttribute("data-photo", photo);
    art.toggleAttribute("data-storm-cut", !photo && effects.tapeClick);
    heading.textContent = scene.title;
    dialog.setAttribute("aria-label", scene.title);
    progress.textContent = photo ? "Notebook photograph" : `${index + 1} / ${scene.panels.length}`;
    speaker.textContent = current.speaker ?? "";
    speaker.hidden = !current.speaker;
    const fallback = scene.id === "ill3" && index < 2 ? recordedTranscript("vo.nov3.signoff")?.[index] : undefined;
    caption.textContent = radioCaption?.scene === scene.id && index < scene.panels.length - (scene.id === "ill3" ? 1 : 0) ? radioCaption.text : fallback ?? current.text;
    panel.hidden = photo;
    skip.hidden = photo;
    returnBench.hidden = !isStorm();
    const awaitingListen = scene.id === "ill2" && radioState === "ready" && !photo;
    next.disabled = listening;
    next.textContent = awaitingListen ? "Listen" : listening ? (radioState === "preparing" ? "Preparing recording…" : "Listening…") : photo ? "Back to notebook" : index === scene.panels.length - 1 ? "Finish scene" : "Continue";
    soundControl.hidden = photo || sound === null;
    if (photo) sound?.stop();
    else sound?.show(effects);

    if (animate && !photo && !reduceMotion.matches) {
      panel.getAnimations().forEach((animation) => animation.cancel());
      panel.animate([{ opacity: .35 }, { opacity: 1 }], { duration: 270, easing: "ease-out" });
    }
  }

  function finish(outcome: CutsceneOutcome) {
    const completion = pending;
    pending = null;
    active = null;
    radioCaption = undefined;
    sound?.stop();
    dialog.close();
    completion?.resolve(outcome);
  }

  function advance() {
    if (!active || next.disabled) return;
    if (!active.photo && active.scene.id === "ill2" && radioState === "ready") {
      radioState = "preparing";
      paint(false);
      onRadioListen?.();
      return;
    }
    // Reading may finish early; only the audio owner's real end can emit a tape cut.
    if (active.photo || radioCaption?.scene === active.scene.id || active.index === active.scene.panels.length - 1) finish("finished");
    else {
      active.index += 1;
      paint();
    }
  }

  function open({ scene, index }: Cutscene, photo: boolean) {
    if (active && !active.photo && !photo && active.scene.id === scene.id && scene.panels[index].captionId === "cap.ill3.cut") {
      if (active.index !== index) {
        active.index = index;
        paint();
      }
      return pending!.promise;
    }

    const dock = !photo && scene.id === "ill3" ? stormDock : undefined;
    if (dialog.parentElement !== (dock ?? document.body)) {
      if (dialog.open) dialog.close();
      (dock ?? document.body).append(dialog);
    }
    pending?.resolve("interrupted");
    let resolve!: (outcome: CutsceneOutcome) => void;
    const promise = new Promise<CutsceneOutcome>((complete) => { resolve = complete; });
    pending = { promise, resolve };
    radioCaption = undefined;
    radioState = undefined;
    active = { scene, index, photo };
    const url = artworkUrl(scene.artwork);
    image.alt = scene.alt;
    placeholderLabel.textContent = photo ? "Photograph placeholder" : "Illustration placeholder";
    placeholder.setAttribute("aria-label", `${placeholderLabel.textContent}. ${scene.alt}`);
    showPlaceholder();
    if (url) {
      image.src = url;
      if (image.complete && image.naturalWidth) {
        image.hidden = false;
        placeholder.hidden = true;
      }
    } else image.removeAttribute("src");

    paint(false);
    if (dock) {
      returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      readStorm();
    } else {
      if (!dialog.open) dialog.showModal();
      next.focus();
    }
    return promise;
  }

  // Clicking the art pages forward, but never starts the recording: Listen is an explicit choice.
  art.addEventListener("click", () => { if (!active?.photo && !(active?.scene.id === "ill2" && radioState === "ready")) advance(); });
  next.addEventListener("click", advance);
  skip.addEventListener("click", () => finish("skipped"));
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (isStorm()) backToControls();
    else finish(active?.photo ? "finished" : "skipped");
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && dialog.parentElement === stormDock) {
      event.preventDefault();
      backToControls();
    }
  });

  return {
    showCutscene: (request: CutsceneRequest) => open(resolveCutscene(request), false),
    openRecordingPhoto: () => open({ scene: photoScene, index: 0 }, true),
    updateStormCut: () => !active?.photo && active?.scene.id === "ill3"
      ? open(resolveCutscene({ id: "ill3", captionId: "cap.ill3.cut", mode: "storm-cut" }), false) : undefined,
    focusStorm: readStorm,
    setRadioCaption(scene: "ill2" | "ill3", text: string) {
      if (active?.photo || active?.scene.id !== scene || radioCaption?.text === text) return;
      radioCaption = { scene, text };
      paint(false);
    },
    setRadioState(scene: "ill2", state: typeof radioState) {
      if (active?.scene.id !== scene || active.photo) return;
      if (state === "stopped" && radioState === "unavailable") return;
      if (state === "unavailable" && radioState !== "unavailable") {
        const transcript = recordedTranscript("vo.nightly.signoff");
        if (transcript?.length) {
          // Preserve the supplied wording while paging the fallback like other story passages.
          active.scene = { ...active.scene, panels: transcript.map((text, index) => ({
            captionId: `cap.ill2.fallback.${index}`, speaker: "Moonlight Radio", text,
          })) };
          active.index = 0;
          radioCaption = undefined;
        }
      }
      radioState = state;
      paint(false);
    },
    dismiss: () => finish("interrupted"),
  };
}
