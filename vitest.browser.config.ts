import { defineConfig } from "vitest/config";

/*
 * What only a browser can answer: two tabs on one record, a paste, what fits on
 * a phone, where the keyboard is. The rest of the suite runs without one and
 * should go on doing so (see vitest.config.ts); this one builds the app and
 * drives it in the Chrome that is already installed.
 */
export default defineConfig({
  test: {
    globals: false,
    environment: "node",
    include: ["browser-tests/**/*.test.ts"],
    globalSetup: ["browser-tests/serve.ts"],
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
