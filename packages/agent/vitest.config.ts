import { configDefaults, defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "agent",
    include: ["src/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "src/**/*.latency.test.ts"],
  },
});
