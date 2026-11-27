import { defineConfig } from "vite";

export default defineConfig(({ mode }) => {
  const pages = mode === "pages";

  return {
    base: pages ? "/rrl/" : "/",
    build: {
      rolldownOptions: {
        input: pages ? "game-preview.html" : ["index.html", "game-preview.html", "service-bench.html", "storybook-preview.html", "game.html"],
      },
    },
  };
});
