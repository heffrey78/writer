import { defineConfig } from "vitest/config";

// The tasks spike's tests: run by hand with `npx vitest run --config spike/tasks/vitest.config.ts`.
// Not part of `npm run check`: the spike isn't shipped, and its code goes once the real work starts.
export default defineConfig({
  test: {
    include: ["spike/tasks/**/*.test.ts"],
  },
});
