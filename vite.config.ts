import { defineConfig } from "vite";

export default defineConfig(({ mode }) => {
  const pages = mode === "pages";

  return {
    base: pages ? "/retro-radio-lab/" : "/",
    build: {
      rolldownOptions: {
        // Pages: the mode menu (copied to index.html by the workflow), the formal game and Free Mode.
        input: pages ? ["game-preview.html", "game.html", "service-bench.html"] : ["index.html", "game-preview.html", "service-bench.html", "storybook-preview.html", "game.html"],
      },
    },
  };
});
