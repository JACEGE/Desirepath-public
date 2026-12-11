import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "vision", include: ["src/**/*.test.ts"] },
});
