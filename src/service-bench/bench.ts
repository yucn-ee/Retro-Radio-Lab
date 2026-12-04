import type { GameEvent, Presence, StoryPresentation } from "../game-host/contracts";
import { mountBobo } from "../game-preview/bobo";
import { mountDeskNote } from "../game-preview/desk-note";
import serviceBenchBackground from "../game-preview/assets/service-bench/service-bench-bg.png";
import { mountIllustrations } from "../game-preview/illustrations";
import { mountObjectiveHud } from "../game-preview/objective-hud";
import { mountRadio } from "../game-preview/radio";
import { getElement } from "../game-preview/dom";
import { markCalibrationChecking, paintCalibrationMeters } from "./calibration-meters";
import { beginTaskEpoch, calibrationHint, carrierLossResolution, GAME_DIAL, RF_FILTER_TABLE, createReceiverState, type StoryDirectorSnapshot, type MvpTaskId, type ReceiverState, type RfBandwidthSetting } from "../receiver";
import { sameReceiverSettings, toggleHold } from "./bench-state";
import { mountAnalyzerArt } from "./analyzer-art";
import { mountBenchRotaries } from "./controls";
import { createMeasurementFeed, type MeasurementDisplay, type MeasurementPublication } from "./measurement-feed";
import { measurementModes, type MeasurementMode } from "./measurements";
import { createBenchPlayback } from "./playback";
import { readRadioSettings, setRadioSettings } from "./receiver-control-adapter";
import { stationSearchFrame } from "./station-search";
import { calibrationCopy } from "./calibration-copy";
import { mountScope } from "./scope";
import { benchTasks, storyBeatOrder, taskOrder, type TaskId } from "./tasks";
import { mountBenchViews } from "./views";
import "../game-preview/styles.css";
import "./styles.css";

type BenchHost = {
  receiver: ReceiverState;
  audio: Pick<ReturnType<typeof createBenchPlayback>, "unlock" | "play" | "setVolume" | "stop">;
  onEvent(event: GameEvent): void;
  onPowerOff(): void;
  onMeasurement(): void;
  openRecordingPhoto(): void;
  playPageTurnSound?(): void;
  instrumentClick?(): void;
  onListen?(side: "before" | "after", task: "C" | "D" | "E"): void;
};

export function mountServiceBench(host?: BenchHost) {
  // Free Mode: the standalone bench opened from the mode menu (service-bench.html?mode=free).
  // Same receiver, DSP, measurements and audio; no story progress, task gating or task hints.
  // The RC detector is selected so the Detector RC and Audio LPF knobs act on the real render.
  const free = !host && new URLSearchParams(location.search).get("mode") === "free";
  const receiver = host?.receiver ?? createReceiverState(free ? { detectorMode: "rc" } : undefined);
  let story: StoryPresentation | undefined;
  let storySnapshot: StoryDirectorSnapshot | undefined;
  const emit = (event: GameEvent) => host?.onEvent(event);
  let taskId: TaskId = "intro";
  let analyzerOn = true;
  let mode: MeasurementMode = benchTasks.intro.mode;
  let compare = true;
  let held: MeasurementPublication | null = null;
  let measurements: MeasurementDisplay = { status: "unavailable", publication: null };
  let audioBlocked = false;
  let powerCycle = 0;
  let handset = false;
  let engineeringTask: MvpTaskId = "B";

  const taskSelect = getElement<HTMLSelectElement>("task-select");
  const chapter = getElement("task-chapter");
  const fullObjective = getElement("task-objective-full");
  const reaction = getElement("bobo-reaction");
  const speaker = getElement("bench-speaker");
  const repair = getElement("repair");
  const progress = getElement<HTMLProgressElement>("repair-progress");
  const operation = getElement("operation-feedback");
  const radioPower = getElement<HTMLButtonElement>("receiver-power");
  const analyzerPower = getElement<HTMLButtonElement>("analyzer-power");
  const modeSelect = getElement<HTMLSelectElement>("mode-select");
  // The game host chooses the analyzer mode from the active task. The standalone bench page and
  // the game's developer mode (?dev=1) keep the manual picker for engineering checks.
  modeSelect.closest<HTMLElement>(".mode-control")!.hidden = !!host && new URLSearchParams(location.search).get("dev") !== "1";
  const compareButton = getElement<HTMLButtonElement>("compare");
  const holdButton = getElement<HTMLButtonElement>("hold");
  const shortcutBandwidth = getElement<HTMLSelectElement>("shortcut-bandwidth");
  const tuneDown = getElement<HTMLButtonElement>("tune-down");
  const tuneUp = getElement<HTMLButtonElement>("tune-up");
  const shortcutFrequency = getElement<HTMLOutputElement>("shortcut-frequency");
  const frequencyDial = getElement<HTMLButtonElement>("tune-scale");
  const crt = getElement("crt");
  const crtMode = getElement("crt-mode");
  const crtState = getElement("crt-state");
  const crtMetrics = getElement("crt-metrics");
  const crtMessage = getElement("crt-message");
  const legend = getElement("crt-legend");
  const audioLabel = getElement("bench-audio-status");
  const canvas = getElement<HTMLCanvasElement>("crt-canvas");
  const scope = mountScope(canvas);
  const help = document.createElement("p");
  help.id = "calibration-hint";
  help.className = "measurement-help";
  help.setAttribute("role", "status");
  const feedback = document.createElement("section");
  feedback.id = "calibration-feedback";
  feedback.className = "calibration-feedback";
  feedback.hidden = true;
  feedback.setAttribute("aria-label", "Receiver calibration");
  const checks = document.createElement("div");
  checks.id = "calibration-checks";
  checks.setAttribute("aria-live", "polite");
  const listenControls = document.createElement("div");
  listenControls.className = "audition-controls";
  for (const side of ["before", "after"] as const) {
    const button = document.createElement("button");
    button.className = "ui-button";
    button.id = `listen-${side}`;
    button.textContent = side === "before" ? "Listen before" : "Listen current";
    button.addEventListener("click", () => {
      const task = storySnapshot?.activeTask;
      if (task && task !== "B") host?.onListen?.(side, task);
    });
    listenControls.append(button);
  }
  const auditionStatus = document.createElement("p");
  auditionStatus.id = "audition-status";
  auditionStatus.setAttribute("role", "status");
  auditionStatus.textContent = "Compare the same voice at the same playback gain.";
  feedback.append(help, checks, listenControls, auditionStatus);
  if (host) getElement("story-reading").insertBefore(feedback, getElement("story-reading").querySelector(".reading-tools"));
  else document.querySelector(".analyzer-face")!.append(help);
  const playback = host?.audio ?? createBenchPlayback();

  function currentPublication() {
    const settings = receiver.get();
    const { status, publication } = measurements;
    return settings.power && status === "ready" && publication && sameReceiverSettings(settings, publication.settings)
      ? publication : null;
  }

  function playCurrent() {
    const publication = currentPublication();
    const audio = publication?.result.audioOutput;
    if (audio?.tag !== "measured") return;
    try {
      if (playback.play(audio.data, receiver.get().volume)) audioBlocked = false;
    } catch {
      audioBlocked = true;
    }
  }

  const feed = createMeasurementFeed((display) => {
    measurements = display;
    playCurrent();
    render();
    host?.onMeasurement();
  }, { current: receiver.get, task: () => engineeringTask });

  if (!host) for (const id of taskOrder) taskSelect.add(new Option(benchTasks[id].title, id));
  for (const [value, label] of Object.entries(measurementModes)) modeSelect.add(new Option(label, value));
  for (const [bandwidth, { bandwidthHz }] of Object.entries(RF_FILTER_TABLE)) {
    const label = bandwidth === "medium" ? "Med" : bandwidth[0].toUpperCase() + bandwidth.slice(1);
    shortcutBandwidth.add(new Option(`${label} · ${bandwidthHz / 1000} kHz`, bandwidth));
  }
  progress.max = storyBeatOrder.length - 1;

  function commitMeasurement(kind?: "tuning" | "filter") {
    if (!receiver.get().power) return;
    playback.stop();
    const settings = receiver.get();
    feed.request(settings, { broadcastIncludesAudioLpf: engineeringTask === "E" });
    if (kind === "tuning") emit({ type: "tuning.committed", frequencyKhz: settings.tuningKhz, locked: isLocked() });
    if (kind === "filter") { host?.instrumentClick?.(); emit({ type: "filter.changed", bandwidth: settings.rfBandwidthSetting }); if (storySnapshot?.activeTask === "C") host?.onListen?.("after", "C"); }
  }

  function isLocked() {
    return currentPublication()?.result.tuningOffsetHz.tag === "measured";
  }

  const paintRotaries = mountBenchRotaries((parameter, value) => receiver.set({ [parameter]: value }), (parameter) => {
    commitMeasurement();
    if (parameter === "detectorTauUs") emit({ type: "detector.committed", tauUs: receiver.get().detectorTauUs });
    else emit({ type: "audioFilter.committed", cutoffHz: receiver.get().audioLpfCutoffHz });
  });
  mountAnalyzerArt();
  const objective = mountObjectiveHud(() => {});
  let storyClue = "";
  if (!host) mountDeskNote(() => {});
  const bobo = mountBobo((greeted) => {
    if (host) {
      const presence: Presence = story?.bobo?.presence ?? "hidden";
      if (greeted) emit({ type: "bobo.clicked", presence });
      return;
    }
    reaction.textContent = greeted && taskId !== "ending" ? "Bobo lifts a paw toward you." : benchTasks[taskId].bobo;
  }, host ? ["bobo", "host-bobo", "bobo-closeup"] : ["bobo"]);
  const radio = mountRadio({
    onChange: (settings) => setRadioSettings(receiver, settings),
    onCommit: commitMeasurement,
    readTuning() {
      const result = currentPublication()?.result;
      const loss = result?.carrierLossDb;
      return {
        strength: loss?.tag === "measured" && Number.isFinite(loss.data) ? Math.min(1, 10 ** (loss.data / 20)) : null,
        locked: result?.tuningOffsetHz.tag === "measured",
      };
    },
    volumeDescription: "playback only",
  }, mountIllustrations({ positionSceneObjects: false, workshopBackground: serviceBenchBackground }));

  const highlighted = [...document.querySelectorAll<HTMLElement>("[data-control]")];

  function renderObjective() {
    if (free) { objective.render(undefined); return; }
    if (host) {
      objective.render(story?.objective ? {
        objective: story.objective, target: "note", clue: storyClue, canReveal: false,
      } : undefined);
      return;
    }
    const task = benchTasks[taskId];
    const poweredIntro = taskId === "intro" && receiver.get().power;
    const instruction = poweredIntro ? "Sweep the dial and watch the analyzer." : task.objective;
    fullObjective.textContent = instruction;
    fullObjective.hidden = !handset;
    objective.render({
      objective: handset && !poweredIntro ? task.shortObjective : instruction,
      target: "note",
      clue: poweredIntro ? "Tuning dial" : task.suggestion,
      canReveal: false,
    });
  }

  function renderTask() {
    const task = benchTasks[taskId];
    taskSelect.value = taskId;
    chapter.textContent = task.chapter;
    renderObjective();
    reaction.textContent = task.bobo;
    speaker.textContent = task.present ? "Bobo" : "Inner voice";
    speaker.closest(".narration")!.setAttribute("data-speaker", task.present ? "bobo" : "inner");
    const waiting = task.beat === "wait";
    repair.hidden = waiting;
    progress.hidden = waiting;
    progress.value = storyBeatOrder.indexOf(task.beat);
    bobo.show(task.present ? ({
      intro: undefined, tuning: "free", listener: "bobo",
      filtering: "bobo", detector: "free", audio: "free", farewell: "broadcast", ending: "ending",
    } as const)[taskId] : undefined);
    const recommended: readonly string[] = task.controls;
    for (const element of highlighted) element.classList.toggle("is-suggested", recommended.includes(element.dataset.control!));
  }

  function setPressed(button: HTMLButtonElement, value: boolean) {
    button.setAttribute("aria-pressed", String(value));
  }

  function render() {
    const settings = receiver.get();
    const live = currentPublication()?.result;
    const currentFrequency = `${settings.tuningKhz} kHz`;
    const isSearch = mode === "rf-spectrum";
    const publication = analyzerOn && settings.power ? held ?? measurements.publication : null;

    radio.render(readRadioSettings(settings), settings.power);
    setPressed(analyzerPower, analyzerOn);
    setPressed(compareButton, compare);
    setPressed(holdButton, held !== null);
    modeSelect.disabled = !analyzerOn;
    compareButton.disabled = !analyzerOn || isSearch || !publication;
    holdButton.disabled = !analyzerOn || isSearch || !publication;
    modeSelect.value = mode;
    shortcutBandwidth.value = settings.rfBandwidthSetting;
    shortcutBandwidth.disabled = !settings.power;
    tuneDown.disabled = !settings.power || settings.tuningKhz <= GAME_DIAL.min;
    tuneUp.disabled = !settings.power || settings.tuningKhz >= GAME_DIAL.max;
    shortcutFrequency.value = currentFrequency;
    paintRotaries(settings, storySnapshot?.controls);

    const missingAudioSpectrum = mode === "audio-spectrum" && !publication?.result.audioFilter;
    const sourceFrame = !analyzerOn || missingAudioSpectrum ? null : mode === "rf-spectrum" ? stationSearchFrame(settings.tuningKhz) : publication?.frames[mode] ?? null;
    // Audio comparison always shows the measured input/output. COMPARE adds the analytic response.
    const frame = sourceFrame && mode === "audio-spectrum" && !compare ? {
      ...sourceFrame, responseAxis: false, traces: sourceFrame.traces.filter((trace) => trace.tag !== "analytic"),
    } : sourceFrame;
    const status = !analyzerOn ? "off" : isSearch ? "guide" : held ? "hold"
      : !settings.power || missingAudioSpectrum ? "unavailable"
      : measurements.status === "ready" && !live ? "stale" : measurements.status;
    const statusLabels = {
      off: "Off", guide: "Illustrative", hold: held?.result.stale ? "Hold · Stale" : "Hold · Measured",
      ready: "Measured", loading: publication ? "Updating · Prior" : "Updating", stale: "Stale", unavailable: "Unavailable",
    };
    crt.dataset.powered = String(analyzerOn);
    crt.dataset.measurementStatus = status;
    crtMode.textContent = measurementModes[mode];
    crtState.textContent = statusLabels[status];
    let metricLabel = isSearch ? currentFrequency : "";
    const active = storySnapshot?.activeTask ?? engineeringTask;
    const taskResult = currentPublication()?.tasks;
    if (storySnapshot?.taskStep === "intro" || storySnapshot?.recheck === "needed") help.textContent = "Choose Begin calibration when you are ready.";
    else if (storySnapshot && storySnapshot.activeTask === null) help.textContent = storySnapshot.waitPhase === "companionship"
      ? "Calibration recorded. Return to the radio and stay with Bobo." : "No calibration is active. Follow the scene or explore the notebook.";
    else if (live && taskResult?.generation === live.renderGeneration && currentPublication()) {
      const task = taskResult.confirmed[active];
      help.textContent = calibrationCopy(calibrationHint(active, { reasonKey: task.reasonKey, status: task.status,
        result: live, state: currentPublication()!.settings }));
    } else help.textContent = !settings.power ? "Switch the receiver on to take a reading." : "Wait for a fresh reading after adjusting the controls.";
    const activeCalibration = !!storySnapshot?.activeTask && storySnapshot.activeTask !== "B";
    feedback.hidden = !activeCalibration;
    for (const button of listenControls.querySelectorAll("button")) button.disabled = !settings.power || storySnapshot?.taskStep === "intro";
    const metrics = taskResult?.confirmed[active]?.metrics;
    const confirmed = taskResult?.confirmed[active];
    // Same freshness rule as the help text: meters only for a publication whose generation matches the task result.
    const fresh = !!live && taskResult?.generation === live.renderGeneration;
    const meterTask = active === "B" ? null : active as "C" | "D" | "E";
    if (!meterTask || !activeCalibration) checks.textContent = "";
    else if (!fresh || !metrics || Object.keys(metrics).length === 0) {
      // A new reading is on its way: hide old values/markers rather than keep showing them.
      if (!settings.power || !markCalibrationChecking(checks, meterTask)) checks.textContent = settings.power ? "Checking — wait for a fresh measurement." : "Switch the receiver on to take a reading.";
    } else paintCalibrationMeters(checks, active as "C" | "D" | "E",
      confirmed?.status === "PASS" ? "calibrated" : confirmed?.reasonKey.endsWith(".confirming") ? "confirming" : "adjusting", metrics);
    if (active === "E" && mode === "audio-spectrum") help.textContent += " Compare measured input and output. The optional dashed filter response describes attenuation; it is not a trace-matching target.";
    const detector = publication?.result.detectorMetrics;
    const audioFilter = publication?.result.audioFilter;
    if (publication && !isSearch) {
      if (mode === "detector-output") {
        metricLabel = detector ? `TE ${detector.data.trackingErrorPost.toFixed(3)} · η ${detector.data.efficiency.toFixed(3)}`
          : publication.settings.detectorMode === "ideal" ? "Ideal detector" : "RC measure unavailable";
      } else if (mode === "audio-output" || mode === "audio-spectrum") {
        metricLabel = audioFilter ? `LPF ${audioFilter.cutoffHz} Hz` : "Audio LPF unavailable";
      } else if (mode === "rf-filter") metricLabel = publication.result.tuningOffsetHz.tag === "measured"
        ? `Dial ${publication.settings.tuningKhz} kHz` : "Noise only";
    }
    if (isSearch || mode === "rf-filter") {
      const r = isSearch ? live : publication?.result;
      if (r?.carrierLossDb) {
        const flat = carrierLossResolution((isSearch ? settings : publication!.settings).rfBandwidthSetting).data.carrierLossFlat;
        metricLabel = flat && r.tuningErrorDialKhz
          ? `Dial error ${r.tuningErrorDialKhz.data > 0 ? "+" : ""}${r.tuningErrorDialKhz.data.toFixed(0)} kHz · guide`
          : `Carrier ${r.carrierLossDb.data.toFixed(1)} dB`;
      } else if (isSearch) metricLabel = `${currentFrequency} · search`;
    }
    crtMetrics.textContent = analyzerOn ? metricLabel : "";
    crtMetrics.title = detector && mode === "detector-output" ? `Raw ripple ${detector.data.rippleRaw.toFixed(3)} · observation only, not a pass criterion` : publication && !isSearch
      ? `${publication.settings.tuningKhz} dial kHz · ${frame?.rf ? frame.rf.edgesHz[1] - frame.rf.edgesHz[0] : publication.settings.bpfBandwidthHz} Hz effective RF bandwidth`
      : "";
    crtMessage.hidden = frame !== null;
    crtMessage.textContent = !analyzerOn ? "Analyzer off" : status === "loading" ? "Rendering receiver…"
      : settings.power ? "Measurement unavailable." : "Switch on the receiver to measure.";
    canvas.hidden = frame === null;
    canvas.setAttribute("aria-label", `${statusLabels[status]} · ${measurementModes[mode]}${isSearch
      ? ` · ${currentFrequency} · full band 600–1600 kHz and local 60 kHz guide, not FFT data`
      : metricLabel ? ` · ${metricLabel}` : ""}`);
    legend.replaceChildren();
    frame?.stations?.forEach((station, index) => {
      const entry = document.createElement("span");
      entry.dataset.trace = index ? "reference" : "current";
      entry.textContent = `${station.dialKhz} ${station.shortLabel}`;
      entry.title = station.label;
      legend.append(entry);
    });
    for (const trace of frame?.traces ?? []) {
      if (trace.role === "reference" && !compare && mode !== "audio-spectrum") continue;
      const entry = document.createElement("span");
      entry.dataset.trace = trace.role;
      entry.textContent = `${trace.label} · ${trace.tag === "measured" ? "meas." : trace.tag === "analytic" ? "analytic" : "illustr."}`;
      entry.title = `${trace.label} · ${trace.tag} · ${trace.unit}`;
      legend.append(entry);
    }
    if (frame?.rf) {
      const band = document.createElement("span");
      band.dataset.trace = "band";
      band.textContent = publication?.result.tuningOffsetHz.tag === "measured" ? "−3 dB band" : "Parked filter · −3 dB";
      band.title = frame.rf.edgesHz.map((hz) => String(hz / 1000)).join("–") + " scaled kHz";
      legend.append(band);
    }
    crt.toggleAttribute("data-many-traces", legend.childElementCount > 2);
    scope.show(frame, compare || mode === "audio-spectrum");

    const audioStatus = !settings.power ? "Receiver · Receiver standby" : audioBlocked ? "Receiver · Audio unavailable"
      : live ? "Receiver · DSP audio" : measurements.status === "loading" ? "Receiver · Rendering" : "Receiver · Awaiting measure";
    if (audioLabel.textContent !== audioStatus) audioLabel.textContent = audioStatus;
    operation.textContent = !settings.power ? "Receiver in standby."
      : `${currentFrequency} · ${live?.tuningOffsetHz.tag === "measured" ? "Station received" : "Searching the dial"}${held ? " · CRT held" : ""}`;
  }

  let previous = receiver.get();
  receiver.subscribe((next) => {
    const before = previous;
    previous = next;
    if (before.power !== next.power) renderObjective();
    if (next.tuningKhz !== before.tuningKhz) emit({
      type: "tuning.changed", frequencyKhz: next.tuningKhz, locked: isLocked(),
      strength: null, // The new setting has no accepted publication yet.
    });
    if (!next.power && before.power) {
      held = null;
      playback.stop();
      feed.clear();
      host?.onPowerOff();
      return;
    }
    if (!sameReceiverSettings(before, next)) { feed.invalidate(); playback.stop(); }
    if (before.volume !== next.volume) playback.setVolume(next.volume);
    render();
  });

  if (!host) taskSelect.addEventListener("change", () => {
    if (!(taskSelect.value in benchTasks)) return;
    radio.cancelGestures();
    taskId = taskSelect.value as TaskId;
    mode = benchTasks[taskId].mode;
    held = null;
    renderTask();
    render();
  });
  radioPower.addEventListener("click", () => {
    radio.cancelGestures();
    const cycle = ++powerCycle;
    if (receiver.get().power) {
      receiver.set({ power: false });
      emit({ type: "power.changed", on: false });
      host?.instrumentClick?.();
      return;
    }
    audioBlocked = false;
    void playback.unlock().then(() => {
      if (cycle !== powerCycle) return;
      playCurrent();
      render();
    }).catch(() => {
      if (cycle !== powerCycle) return;
      audioBlocked = true;
      render();
    });
    receiver.set({ power: true });
    commitMeasurement();
    emit({ type: "power.changed", on: true });
    host?.instrumentClick?.();
  });
  analyzerPower.addEventListener("click", () => {
    analyzerOn = !analyzerOn;
    held = null;
    render();
    host?.instrumentClick?.();
  });
  modeSelect.addEventListener("change", () => {
    if (!(modeSelect.value in measurementModes)) return;
    mode = modeSelect.value as MeasurementMode;
    held = null;
    render();
  });
  compareButton.addEventListener("click", () => {
    compare = !compare;
    render();
    host?.instrumentClick?.();
  });
  holdButton.addEventListener("click", () => {
    held = toggleHold(held, measurements.publication);
    render();
    host?.instrumentClick?.();
  });

  shortcutBandwidth.addEventListener("change", () => {
    const rfBandwidthSetting = shortcutBandwidth.value as RfBandwidthSetting;
    if (rfBandwidthSetting in RF_FILTER_TABLE && rfBandwidthSetting !== receiver.get().rfBandwidthSetting) {
      receiver.set({ rfBandwidthSetting });
      commitMeasurement("filter");
    }
  });

  frequencyDial.tabIndex = 0;
  frequencyDial.addEventListener("click", (event) => {
    if (event.detail === 0) radio.focusDial();
  });
  frequencyDial.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const offset = event.key === "ArrowLeft" ? -GAME_DIAL.step : GAME_DIAL.step;
    const tuningKhz = receiver.get().tuningKhz + offset;
    if (tuningKhz >= GAME_DIAL.min && tuningKhz <= GAME_DIAL.max) {
      receiver.set({ tuningKhz });
      commitMeasurement("tuning");
    }
  });

  if (free) {
    // Hide story-only parts; every control stays available (no Story Director gating here).
    for (const selector of ["#objective-hud", "#bench-debug", "#repair", ".bench-footer .narration"]) {
      document.querySelector<HTMLElement>(selector)!.hidden = true;
    }
    help.hidden = true; // task-specific hints do not apply
    // Shares the Story Mode analyzer presentation (styles.css `[data-free]` rules).
    document.querySelector("#service-bench")!.toggleAttribute("data-free", true);
    chapter.textContent = "Free Mode";
    const back = document.querySelector<HTMLAnchorElement>(".bench-header .workshop-link")!;
    back.href = "./game-preview.html"; // the mode menu (index.html on GitHub Pages)
    back.innerHTML = `<span aria-hidden="true">‹</span> Modes`;
    back.setAttribute("aria-label", "Back to mode selection");
    document.title = "Free Mode · Retro Radio Lab";
  } else if (!host) renderTask();
  else {
    repair.hidden = true;
    progress.hidden = true;
  }
  const views = mountBenchViews((compactFace) => {
    handset = compactFace;
    renderObjective();
    radio.cancelGestures();
    render();
  }, host ? {
    openRecordingPhoto: host.openRecordingPhoto,
    playPageTurnSound: host.playPageTurnSound,
    openedNotebookPage: (page) => emit({ type: "object.opened", id: "notebook", page }),
    closedNotebook: () => emit({ type: "object.closed", id: "notebook" }),
    selectedTab: (tab) => {
      if (tab !== "notebook") emit({ type: "view.changed", view: tab });
    },
  } : undefined);

  return {
    setAuditionStatus(text: string) { auditionStatus.textContent = text; },
    setNotebookUnlocked: views.setNotebookUnlocked,
    closeReaders: views.closeReaders,
    setDeskNoteAvailable: views.setDeskNoteAvailable,
    setStorySnapshot(next: StoryDirectorSnapshot) { storySnapshot = next; render(); },
    beginTaskEpoch() { beginTaskEpoch(); feed.invalidate(); },
    setStoryClue(clue: string) { storyClue = clue; renderObjective(); },
    cancelGestures: radio.cancelGestures,
    getMeasurement: () => currentPublication()?.result ?? null,
    getTasks: () => currentPublication()?.tasks ?? null,
    setEngineeringTask(task: MvpTaskId) {
      engineeringTask = task;
      if (task === "E") compare = false;
      feed.invalidate();
      receiver.set({ serviceMode: task === "D" || task === "E", detectorMode: task === "D" || task === "E" ? "rc" : receiver.get().detectorMode });
      // Story mode has no manual mode picker: B/C RF Spectrum, D Detector Output, E Audio Output.
      mode = task === "D" ? "detector-output" : task === "E" ? "audio-output" : "rf-filter";
      held = null;
      if (receiver.get().power) commitMeasurement();
      render();
    },
    showAnalyzer: () => views.selectTab("analyzer"),
    resetView() {
      engineeringTask = "B";
      powerCycle++;
      held = null;
      analyzerOn = true;
      mode = benchTasks.intro.mode;
      compare = true;
      radio.cancelGestures();
      feed.clear();
      views.reset();
    },
    present(next: StoryPresentation) {
      story = next;
      chapter.textContent = next.title;
      speaker.textContent = next.speaker ?? "Inner voice";
      reaction.textContent = next.line ?? "";
      const { presence, pose } = next.bobo ?? { presence: "hidden", pose: 1 };
      bobo.setPresence(presence, pose);
      renderObjective();
    },
  };
}
