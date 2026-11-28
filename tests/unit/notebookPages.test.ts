import { expect, it } from "vitest";
import { notebookPages } from "../../src/service-bench/notebook-pages";

it("keeps the notebook page IDs and reading order expected by the Game Host", () => {
  expect(notebookPages.map(({ id }) => id)).toEqual([
    "receiver-architecture",
    "using-the-service-analyzer",
    "signal-and-noise",
    "frequency-tuning",
    "carrier-and-sidebands",
    "rf-filtering",
    "bandwidth-and-sound-quality",
    "envelope-detection",
    "rc-time-constant",
    "audio-low-pass-filtering",
    "engineers-reference",
  ]);
});
