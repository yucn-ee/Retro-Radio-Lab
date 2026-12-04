import { afterEach, describe, expect, it, vi } from "vitest";

const publicAudio = import.meta.glob("../../public/test-audio/*.wav");

// The Broadcast Check clip must follow Vite's base: "/" locally, "/retro-radio-lab/" on GitHub Pages.
async function urlWithBase(base: string) {
  vi.resetModules();
  vi.stubEnv("BASE_URL", base);
  return (await import("../../src/audio/speech")).SPEECH_CLIP_URL;
}

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("SPEECH_CLIP_URL follows the deployment base", () => {
  it("is /test-audio/speech-test.wav at the default base", async () => {
    expect(await urlWithBase("/")).toBe("/test-audio/speech-test.wav");
  });

  it("is /retro-radio-lab/test-audio/speech-test.wav under the GitHub Pages base", async () => {
    expect(await urlWithBase("/retro-radio-lab/")).toBe("/retro-radio-lab/test-audio/speech-test.wav");
  });

  it("points at a file that exists in public/", async () => {
    const url = await urlWithBase("/retro-radio-lab/");
    expect(Object.keys(publicAudio)).toContain(`../../public/${url.slice("/retro-radio-lab/".length)}`);
  });
});
