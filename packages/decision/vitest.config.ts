import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "decision", include: ["src/**/*.test.ts"] },
});
