import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

import { astroComponents } from "./src/tests/astro-components";

export default defineConfig({
  plugins: [astroComponents()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
