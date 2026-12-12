import { defineConfig } from "vitest/config";

// Used only by `pnpm bench`; the project config (vitest.config.ts) never includes the *.run.ts files.
export default defineConfig({
  test: {
    name: "bench-run",
    include: ["src/main.run.ts", "src/report.run.ts", "src/verify.run.ts"],
    testTimeout: 24 * 3600_000,
  },
});
