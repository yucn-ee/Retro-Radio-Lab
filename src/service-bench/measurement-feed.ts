import type { BenchReceiver, MeasurementDisplay, MeasurementPublication } from "./measurements";

/** Schedules the mock provider for the preview. A real integration can subscribe to Receiver_Core publications. */
export function createMeasurementFeed(
  measure: (receiver: Readonly<BenchReceiver>) => Promise<MeasurementPublication | null>,
  publish: (display: MeasurementDisplay) => void,
  settleMs = 150,
) {
  let display: MeasurementDisplay = { status: "unavailable", publication: null };
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function update(next: MeasurementDisplay) {
    display = next;
    publish(next);
  }

  function invalidate() {
    clearTimeout(timer);
    return ++generation;
  }

  return {
    request(receiver: Readonly<BenchReceiver>) {
      const request = invalidate();
      if (!receiver.powered) {
        update({ status: "unavailable", publication: null });
        return;
      }
      update({ status: "loading", publication: display.publication });
      timer = setTimeout(async () => {
        try {
          const publication = await measure(receiver);
          if (request !== generation) return;
          update(publication ? { status: "ready", publication } : { status: "unavailable", publication: null });
        } catch {
          if (request !== generation) return;
          const previous = display.publication;
          update(previous ? { status: "stale", publication: previous } : { status: "unavailable", publication: null });
        }
      }, settleMs);
    },
  };
}
