import { getElement } from "../game-preview/dom";
import { mountDeskNote } from "../game-preview/desk-note";
import { mountWorkshopArtwork } from "../game-preview/illustrations";
import { mountPrologue } from "../game-preview/prologue";
import { mountWorkshop } from "../game-preview/workshop";
import { createReceiverState, GAME_DIAL, RECEIVER_CONTROL_DEFAULTS, type RenderResult, type TaskMonitorUpdate } from "../receiver";
import { taskLabel } from "../service-bench/task-label";
import { mountServiceBench } from "../service-bench/bench";
import { mountStorybook } from "../storybook/player";
import type { CutsceneOutcome, CutsceneRequest } from "../storybook/scenes";
import { createGameAudio } from "./audio";
import type { ConnectDirector, DirectorAdapter, GameEvent, GameSessionPort, GameView, StoryPresentation, TaskId } from "./contracts";
import { composeGame } from "./layout";
import { mountGameObjects } from "./objects";
import "./styles.css";

const intro: StoryPresentation = {
  beat: "intro",
  title: "The last repair",
  objective: "Switch the radio on.",
  line: "Granddad’s workshop. It still smells of solder and dust.",
};
const tasks: readonly TaskId[] = ["B", "C", "D", "E"];

export function mountGameHost(connectDirector?: ConnectDirector) {
  const layout = composeGame();
  const receiver = createReceiverState();
  let director: DirectorAdapter | undefined;
  let session = new AbortController();
  let scene: GameView = "workshop";
  let story = intro;
  let begun = false;
  let lastInput = performance.now();
  const measurementListeners = new Set<(result: RenderResult | null) => void>();
  const taskListeners = new Set<(update: TaskMonitorUpdate | null) => void>();
  const playedStorms = new Set<string>();
  let storm: { runId: string; promise: Promise<CutsceneOutcome> } | undefined;

  function emit(event: GameEvent) {
    if (session.signal.aborted || !begun) return;
    if (director) director.onEvent(event);
    else if (event.type === "power.changed") {
      present({ ...intro, objective: event.on ? "Sweep the dial and watch the analyzer." : intro.objective });
    }
  }

  const audio = createGameAudio((...events) => {
    const active = session;
    for (const event of events) if (session === active) emit(event);
  });
  const player = mountStorybook({ stormDock: layout.stormDock });
  const objects = mountGameObjects(emit);
  mountWorkshopArtwork({ imageId: "host-workshop-art", notebookId: "host-workshop-notebook", boboId: "host-bobo" });
  mountDeskNote((side) => {
    workshop.setNoteDiscovered(true);
    emit({ type: "object.opened", id: "desk-note", side });
  }, ["host-workshop-notebook", "host-recall-note"]);

  const bench = mountServiceBench({
    receiver,
    audio: audio.receiver,
    onEvent: emit,
    onPowerOff() {
      audio.clear();
      dismissIllustration();
    },
    onMeasurement() {
      if (session.signal.aborted || !begun) return;
      const result = bench.getMeasurement();
      for (const listener of measurementListeners) listener(result);
      for (const listener of taskListeners) listener(bench.getTasks());
      renderTaskAvailability();
    },
    openRecordingPhoto() { if (begun) void player.openRecordingPhoto(); },
  });
  const workshop = mountWorkshop(bench.cancelGestures, {
    radioId: "host-radio", recallId: "host-recall-note",
    onView: (view) => changeView(view, true),
  });
  const engineeringSelect = getElement<HTMLSelectElement>("task-select");
  for (const id of tasks) engineeringSelect.add(new Option("Task " + id, id));
  const debug = getElement("bench-debug");
  debug.hidden = false;
  debug.querySelector("summary")!.textContent = "Engineering";
  getElement("task-help").textContent = "Select the measurement context. Story progression awaits the Story Director.";
  debug.querySelector("label")!.textContent = "Engineering task";
  engineeringSelect.addEventListener("change", () => bench.setEngineeringTask(engineeringSelect.value as TaskId));
  const prologue = mountPrologue();
  const action = getElement<HTMLButtonElement>("chapter-action");
  const actionLabel = getElement("action-label");
  const sheet = getElement("dialogue-sheet");
  const line = getElement("dialogue");
  const benchShortcut = getElement<HTMLButtonElement>("notebook-open");

  function dismissIllustration() {
    storm = undefined;
    layout.illustrationShortcut.hidden = true;
    player.dismiss();
  }

  function changeView(view: GameView, fromWorkshop = false) {
    if (scene === view) return;
    objects.close();
    dismissIllustration();
    scene = view;
    layout.arrange(view === "analyzer");
    if (view === "analyzer") layout.backWorkshop.focus({ preventScroll: true });
    else if (!fromWorkshop) workshop.show(view);
    emit({ type: "view.changed", view });
  }

  function goTo(view: GameView) {
    if (!begun || scene === view) return;
    if (view === "analyzer") {
      bench.cancelGestures();
      bench.showAnalyzer();
    }
    changeView(view);
  }

  function renderTaskAvailability() {
    const result = bench.getTasks();
    layout.engineering.textContent = tasks.map((task) => {
      const value = result?.confirmed[task];
      if (!value) return task + " · Unavailable";
      return task + " · " + taskLabel(value);
    }).join(" / ");
    const task = engineeringSelect?.value as TaskId;
    const metrics = result?.confirmed[task]?.metrics;
    layout.engineering.title = result ? JSON.stringify(result.confirmed, null, 2) : "No current measurement";
    if (metrics) {
      const fields = task === "D" ? [["TE", "trackingErrorPost", ""], ["η", "efficiency", ""]]
        : task === "E" ? [["Hiss reduction", "hissReductionDb", " dB"], ["Voice loss", "voiceLossDb1700", " dB"]]
        : task === "C" ? [["DIR", "dirDb", " dB"], ["Voice", "fidelity1700Db", " dB"]]
        : [["Level loss", "levelLossDb1000", " dB"]];
      const measured = fields.filter(([, key]) => Number.isFinite(metrics[key]))
        .map(([name, key, unit]) => name + " " + metrics[key].toFixed(3) + unit);
      if (measured.length) layout.engineering.textContent += " · " + measured.join(" · ");
    }
  }

  function present(next: StoryPresentation) {
    story = next;
    layout.workshop.dataset.chapter = next.beat;
    bench.present(next);
    sheet.hidden = !next.line;
    line.textContent = next.line ?? "";
    actionLabel.textContent = next.action ?? "";
    action.hidden = !next.action;
    objects.present(next.cassetteAvailable ?? false, next.transcript);
    renderTaskAvailability();
  }

  function showCutscene(request: CutsceneRequest, runId?: string): Promise<CutsceneOutcome> {
    if (!begun) return Promise.resolve("interrupted");
    if (request.id !== "ill3") {
      dismissIllustration();
      return player.showCutscene(request);
    }
    if (!runId) return Promise.resolve("interrupted");
    if (request.mode === "storm-cut" || request.captionId === "cap.ill3.cut") {
      return (storm?.runId === runId && player.updateStormCut()) || Promise.resolve("interrupted");
    }
    if (storm?.runId === runId) return storm.promise;
    if (playedStorms.has(runId)) return Promise.resolve("interrupted");
    playedStorms.add(runId);
    const active = session;
    goTo("analyzer");
    if (session !== active || scene !== "analyzer") return Promise.resolve("interrupted");
    const promise = player.showCutscene(request);
    const showing = { runId, promise };
    storm = showing;
    layout.illustrationShortcut.hidden = false;
    void promise.then(() => {
      if (storm !== showing) return;
      storm = undefined;
      layout.illustrationShortcut.hidden = true;
    });
    return promise;
  }

  function makePort(signal: AbortSignal): GameSessionPort {
    return {
      signal,
      getReceiver: receiver.get,
      getMeasurement: bench.getMeasurement,
      getTaskResults: bench.getTasks,
      onTaskResults(listener) {
        if (signal.aborted) return () => {};
        const notify = (update: TaskMonitorUpdate | null) => { if (!signal.aborted) listener(update); };
        taskListeners.add(notify);
        return () => { taskListeners.delete(notify); };
      },
      setEngineeringTask(task) { if (!signal.aborted) bench.setEngineeringTask(task); },
      onMeasurement(listener) {
        if (signal.aborted) return () => {};
        const notify = (result: RenderResult | null) => { if (!signal.aborted) listener(result); };
        measurementListeners.add(notify);
        return () => { measurementListeners.delete(notify); };
      },
      goTo(view) { if (!signal.aborted) goTo(view); },
      present(next) { if (!signal.aborted) present(next); },
      showCutscene(request, runId) {
        return signal.aborted ? Promise.resolve("interrupted") : showCutscene(request, runId);
      },
      openRecordingPhoto() {
        return signal.aborted || !begun ? Promise.resolve("interrupted") : player.openRecordingPhoto();
      },
      playCue(request) {
        if (signal.aborted || !begun) return Promise.resolve("interrupted");
        if (!receiver.get().power && request.cueId !== "music.storybook") return Promise.resolve("interrupted");
        return audio.playCue(request);
      },
      stopCue(cueId) { if (!signal.aborted) audio.stopCue(cueId); },
      setGain(cueId, gainDb) { if (!signal.aborted) audio.setGain(cueId, gainDb); },
      restart() { if (!signal.aborted) restart(); },
    };
  }

  function restart() {
    begun = false;
    session.abort();
    director?.dispose?.();
    director = undefined;
    measurementListeners.clear();
    taskListeners.clear();
    playedStorms.clear();
    objects.close();
    dismissIllustration();
    audio.clear();
    receiver.set(RECEIVER_CONTROL_DEFAULTS);
    bench.resetView();
    scene = "workshop";
    layout.arrange(false);
    workshop.reset();
    prologue.reset();
    engineeringSelect.value = "B";
    present(intro);
    session = new AbortController();
    director = connectDirector?.(makePort(session.signal));
    renderTaskAvailability();
    prologue.showOnce(() => {
      begun = true;
      lastInput = performance.now();
      emit({ type: "prologue.completed" });
      if (scene === "workshop") emit({ type: "view.changed", view: "workshop" });
    });
  }

  layout.openBench.addEventListener("click", () => goTo("analyzer"));
  layout.backWorkshop.addEventListener("click", () => goTo("workshop"));
  layout.openRadio.addEventListener("click", () => goTo("radio"));
  for (const control of [layout.restart, layout.benchRestart]) control.addEventListener("click", restart);
  layout.illustrationShortcut.addEventListener("click", player.focusStorm);
  // The Workshop uses the same notebook dialog and page events as the Bench.
  benchShortcut.addEventListener("click", () => {
    if (scene !== "analyzer" && window.matchMedia("(max-width: 1199px)").matches) {
      goTo("analyzer");
    }
  }, { capture: true });
  action.addEventListener("click", () => {
    if (!story.action) return;
    const { action: label, beat } = story;
    const activeSession = session;
    emit({ type: "chapter.actionPressed", beat, action: label });
    if (label === "Play again" && session === activeSession) restart();
  });
  function radioControls(settings = receiver.get()) {
    layout.down.disabled = layout.up.disabled = !settings.power;
    layout.down.setAttribute("aria-disabled", String(settings.tuningKhz === GAME_DIAL.min));
    layout.up.setAttribute("aria-disabled", String(settings.tuningKhz === GAME_DIAL.max));
    layout.frequency.value = settings.power ? String(settings.tuningKhz) : "—";
    layout.volume.value = settings.volume.toFixed(2);
    layout.closeUp.dataset.powered = String(settings.power);
  }
  receiver.subscribe(radioControls);
  radioControls();
  for (const event of ["pointerdown", "keydown", "input"] as const) {
    document.addEventListener(event, () => { lastInput = performance.now(); }, { capture: true });
  }
  window.setInterval(() => {
    if (!document.hidden) emit({ type: "idle.tick", idleMs: performance.now() - lastInput });
  }, 1000);
  restart();
}
