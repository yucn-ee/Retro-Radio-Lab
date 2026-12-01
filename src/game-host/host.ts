import { createVisibleClock } from "./visible-clock";
import { getElement } from "../game-preview/dom";
import { mountDeskNote } from "../game-preview/desk-note";
import { mountWorkshopArtwork } from "../game-preview/illustrations";
import { mountPrologue } from "../game-preview/prologue";
import { mountWorkshop } from "../game-preview/workshop";
import { createReceiverState, GAME_DIAL, RECEIVER_CONTROL_DEFAULTS, type RenderResult, type TaskMonitorUpdate, type TaskResult, type StoryDirectorSnapshot } from "../receiver";
import { taskLabel } from "../service-bench/task-label";
import { mountServiceBench } from "../service-bench/bench";
import { mountStorybook } from "../storybook/player";
import type { CutsceneOutcome, CutsceneRequest } from "../storybook/scenes";
import { createCutsceneQueue } from "./cutscene-queue";
import { storyClue } from "./guidance";
import { createGameAudio } from "./audio";
import type { ConnectDirector, DirectorAdapter, GameEvent, GameSessionPort, GameView, StoryPresentation, TaskId, BroadcastCue } from "./contracts";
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
  let snapshot: StoryDirectorSnapshot | undefined;
  let unsubscribeDirector: (() => void) | undefined;
  let sessionNumber = 0;
  const latched: Partial<Record<TaskId, TaskResult>> = {};
  const unavailableCues = new Set<BroadcastCue>();
  const clock = createVisibleClock();
  let lastInput = clock.now();
  const measurementListeners = new Set<(result: RenderResult | null) => void>();
  const taskListeners = new Set<(update: TaskMonitorUpdate | null) => void>();
  const playedStorms = new Set<string>();
  let storm: { runId: string; promise: Promise<CutsceneOutcome> } | undefined;

  function emit(event: GameEvent) {
    if (session.signal.aborted || !begun) return;
    if (director) {
      director.onEvent(event);
      // Some public state changes (e.g. power-off -> farewell idle) emit a presentation only.
      const latest = director.getSnapshot?.();
      if (latest) syncDirector(latest);
    }
    else if (event.type === "power.changed") {
      present({ ...intro, objective: event.on ? "Sweep the dial and watch the analyzer." : intro.objective });
    }
  }

  const audio = createGameAudio((...events) => {
    const active = session;
    for (const event of events) if (session === active) emit(event);
  });
  const player = mountStorybook({ stormDock: layout.stormDock });
  let memoryMusic = 0;
  const memories = createCutsceneQueue(async (request) => {
    objects.close();
    bench.closeReaders();
    const owner = ++memoryMusic;
    if (receiver.get().power) void audio.playCue({ cueId: "music.storybook", runId: `memory-${sessionNumber}-${owner}` });
    try { return await player.showCutscene(request); }
    finally { if (memoryMusic === owner) audio.stopCue("music.storybook"); }
  }, () => {
    memoryMusic++;
    audio.stopCue("music.storybook");
    player.dismiss();
  });
  const objects = mountGameObjects(emit);
  const audioStatus = document.createElement("p");
  audioStatus.className = "game-audio-status";
  audioStatus.id = "game-audio-status";
  audioStatus.setAttribute("role", "status");
  getElement("story-reading").append(audioStatus);
  mountWorkshopArtwork({ imageId: "host-workshop-art", notebookId: "host-workshop-notebook", boboId: "host-bobo" });
  mountDeskNote((side) => {
    workshop.setNoteDiscovered(true);
    emit({ type: "object.opened", id: "desk-note", side });
  }, ["host-workshop-notebook", "host-recall-note"], () => snapshot?.deskNoteAvailable === true);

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
  const developerMode = new URLSearchParams(location.search).get("dev") === "1";
  debug.hidden = Boolean(connectDirector) && !developerMode;
  layout.engineering.hidden = !developerMode;
  // Keep the complete live diagnostics in the opt-in developer panel, not the dialogue footer.
  debug.querySelector(".bench-debug-content")!.append(layout.engineering);
  const evidence = document.createElement("details");
  evidence.className = "engineering-evidence";
  evidence.hidden = !developerMode;
  evidence.innerHTML = `<summary>Task metrics &amp; reason codes</summary><pre></pre>`;
  debug.querySelector(".bench-debug-content")!.append(evidence);
  debug.querySelector("summary")!.textContent = "Engineering";
  getElement("task-help").textContent = "Development preview only. Story Director selects the live task context.";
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
    memories.clear();
  }

  function changeView(view: GameView, fromWorkshop = false, preserveMemories = false) {
    if (scene === view) return;
    objects.close();
    bench.closeReaders();
    if (!preserveMemories) dismissIllustration();
    scene = view;
    layout.arrange(view === "analyzer");
    if (view === "analyzer") layout.backWorkshop.focus({ preventScroll: true });
    else if (!fromWorkshop) workshop.show(view);
    emit({ type: "view.changed", view });
  }

  function goTo(view: GameView, preserveMemories = false) {
    if (!begun) return;
    // A Director transition can target the current scene while a local reader or mobile tab is open.
    if (preserveMemories) objects.close();
    if (view === "analyzer") {
      bench.cancelGestures();
      bench.showAnalyzer();
    }
    changeView(view, false, preserveMemories);
  }

  function renderTaskAvailability() {
    const result = bench.getTasks();
    layout.engineering.textContent = tasks.map((task) => {
      const value = latched[task] ?? result?.confirmed[task];
      if (!value) return task + " · Unavailable";
      return task + " · " + taskLabel(value);
    }).join(" / ");
    const task = engineeringSelect?.value as TaskId;
    const metrics = result?.confirmed[task]?.metrics;
    layout.engineering.title = JSON.stringify({ current: result?.confirmed ?? null, latched }, null, 2);
    evidence.querySelector("pre")!.textContent = layout.engineering.title;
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
    const changedBeat = story.beat !== next.beat;
    story = next;
    if (changedBeat && next.beat === "storm") void audio.playCue({ cueId: "amb.rain.loop", runId: `rain-${sessionNumber}` });
    if (changedBeat && (next.beat === "farewell" || next.beat === "ending")) {
      audio.stopCue("amb.rain.loop");
      audio.stopCue("music.storybook");
    }
    if (changedBeat && next.beat !== "storm") audio.stopCue("vo.nov3.signoff");
    layout.workshop.dataset.chapter = next.beat;
    bench.present(next);
    bench.setStoryClue(storyClue(next, snapshot));
    sheet.hidden = !next.line;
    getElement("story-reading").dataset.speaker = next.speaker === "Moonlight Radio" ? "host" : next.speaker === "Bobo" ? "bobo" : "player";
    const voice = document.createElement("span");
    voice.className = "speaker-name";
    voice.textContent = next.speaker ?? "Inner voice";
    const copy = document.createElement("p");
    copy.textContent = next.line ?? "";
    line.replaceChildren(voice, copy);
    actionLabel.textContent = next.action ?? "";
    action.hidden = !next.action;
    objects.present(next.cassetteAvailable ?? false, next.transcript);
    renderProgress();
    syncAudioStatus();
    renderTaskAvailability();
  }

  function showCutscene(request: CutsceneRequest, runId?: string): Promise<CutsceneOutcome> {
    if (!begun) return Promise.resolve("interrupted");
    if (request.id !== "ill3") {
      return memories.show(request);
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
      now: clock.now,
      beginTaskEpoch() { if (!signal.aborted) bench.beginTaskEpoch(); },
      getMeasurement: bench.getMeasurement,
      getTaskResults: bench.getTasks,
      onTaskResults(listener) {
        if (signal.aborted) return () => {};
        const notify = (update: TaskMonitorUpdate | null) => { if (!signal.aborted) listener(update); };
        taskListeners.add(notify);
        return () => { taskListeners.delete(notify); };
      },
      setEngineeringTask(task) { if (!signal.aborted) { engineeringSelect.value = task; bench.setEngineeringTask(task); } },
      onMeasurement(listener) {
        if (signal.aborted) return () => {};
        const notify = (result: RenderResult | null) => { if (!signal.aborted) listener(result); };
        measurementListeners.add(notify);
        return () => { measurementListeners.delete(notify); };
      },
      goTo(view) { if (!signal.aborted) goTo(view, true); },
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
        const active = session;
        return audio.playCue(request).then((result) => {
          if (active !== session || signal.aborted) return "interrupted";
          if (request.cueId === "vo.nov3.signoff" || request.cueId === "vo.nov4.signoff") {
            if (result === "unavailable") unavailableCues.add(request.cueId);
            else unavailableCues.delete(request.cueId);
            syncAudioStatus();
          }
          return result;
        });
      },
      stopCue(cueId) { if (!signal.aborted) audio.stopCue(cueId); },
      setGain(cueId, gainDb) { if (!signal.aborted) audio.setGain(cueId, gainDb); },
      restart() { if (!signal.aborted) restart(); },
    };
  }

  function syncAudioStatus() {
    const preparing = snapshot?.broadcastStatus === "loading" || snapshot?.farewellPhase === "preparing";
    audioStatus.textContent = !receiver.get().power ? "" : preparing ? "Preparing calibrated playback…"
      : snapshot?.farewellPhase === "unavailable" ? "Recording unavailable · Transcript is available."
      : snapshot?.broadcastIsStandIn ? "Test speech · calibrated receiver output. Host recording pending."
      : story.beat === "storm" && unavailableCues.has("vo.nov3.signoff") ? "Tape audio unavailable · captions remain available." : "";
    audioStatus.hidden = !audioStatus.textContent;
  }

  const actionStatus = document.createElement("p");
  actionStatus.className = "calibration-status";
  actionStatus.id = "calibration-status";
  actionStatus.setAttribute("role", "status");
  action.after(actionStatus);
  function renderProgress() {
    const continuing = story.action === "Continue";
    action.disabled = !story.action || continuing && snapshot?.continueAvailable !== true;
    const reasons = { confirming: "Checking this setting…", "settings-changed": "Settings changed. Wait for a fresh check.",
      "not-passed": "Adjust the receiver and check again.", reading: "Finish reading, then continue.", story: "Stay tuned and follow the scene." };
    actionStatus.textContent = (continuing || !story.action) && snapshot?.continueBlockedReason ? reasons[snapshot.continueBlockedReason] : "";
    actionStatus.hidden = !actionStatus.textContent;
    if (snapshot) {
      layout.workshop.dataset.taskStep = snapshot.taskStep ?? "";
      layout.workshop.dataset.activeTask = snapshot.activeTask ?? "";
    }
  }
  function syncDirector(next: StoryDirectorSnapshot) {
    snapshot = next;
    bench.setStorySnapshot(next);
    bench.setDeskNoteAvailable(next.deskNoteAvailable);
    for (const id of ["host-workshop-notebook", "host-recall-note", "workshop-notebook", "recall-note"]) {
      getElement<HTMLButtonElement>(id).disabled = !next.deskNoteAvailable;
    }
    renderProgress();
    bench.setNotebookUnlocked(next.notebookUnlocked);
    bench.setStoryClue(storyClue(story, next));
    layout.workshop.dataset.storyBeat = next.beat;
    layout.workshop.dataset.waitPhase = next.waitPhase ?? "";
    layout.workshop.dataset.farewellPhase = next.farewellPhase;
    syncAudioStatus();
    renderTaskAvailability();
  }

  function restart() {
    begun = false;
    session.abort();
    unsubscribeDirector?.();
    unsubscribeDirector = undefined;
    director?.dispose?.();
    snapshot = undefined;
    for (const task of tasks) delete latched[task];
    audioStatus.textContent = "";
    unavailableCues.clear();
    sessionNumber++;
    director = undefined;
    measurementListeners.clear();
    taskListeners.clear();
    playedStorms.clear();
    objects.close();
    bench.closeReaders();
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
    if (director?.getSnapshot) {
      syncDirector(director.getSnapshot());
      unsubscribeDirector = director.subscribe?.((event, next) => {
        if (event.type === "task.latched") latched[event.task] = event.result;
        syncDirector(next);
      });
    }
    renderTaskAvailability();
    prologue.showOnce(() => {
      begun = true;
      lastInput = clock.now();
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
    if (!story.action || action.disabled) return;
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
  receiver.subscribe(() => { if (begun && director?.getSnapshot) syncDirector(director.getSnapshot()); });
  radioControls();
  for (const event of ["pointerdown", "keydown", "input"] as const) {
    document.addEventListener(event, () => { lastInput = clock.now(); }, { capture: true });
  }
  const ticker = window.setInterval(() => {
    if (!document.hidden) emit({ type: "idle.tick", idleMs: clock.now() - lastInput });
  }, 1000);
  window.addEventListener("pageshow", (event) => { if (event.persisted) location.reload(); });
  window.addEventListener("pagehide", () => {
    begun = false;
    session.abort(); director?.dispose?.(); unsubscribeDirector?.();
    objects.close(); bench.closeReaders(); dismissIllustration(); audio.clear();
    receiver.set({ power: false }); clock.dispose(); clearInterval(ticker);
  }, { once: true });
  restart();
}
