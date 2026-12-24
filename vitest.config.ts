import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "packages/*",
      {
        root: "packages/agent",
        test: {
          name: "agent-speed",
          include: ["src/**/*.latency.test.ts"],
          sequence: { groupOrder: 1 },
        },
      },
    ],
    passWithNoTests: true,
  },
});
