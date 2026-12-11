import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "perception", include: ["src/**/*.test.ts"] },
});
