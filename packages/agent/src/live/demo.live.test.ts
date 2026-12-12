import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadEnvFile } from "../providers/index.js";
import { type Harness, startHarness } from "../testing/harness.js";
import { runDemo, SCENARIOS } from "./liveDemo.js";

loadEnvFile();
const live = process.env["DESIREPATH_LIVE"] === "1" && Boolean(process.env["ANTHROPIC_API_KEY"]);

const out = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

if (process.env["DESIREPATH_LIVE"] === "1" && !live) {
  out("live demo skipped: ANTHROPIC_API_KEY is not set (environment or repo .env)");
}

describe.skipIf(!live)("live demo (real providers)", () => {
  let h: Harness;
  const dbDir = live ? mkdtempSync(join(tmpdir(), "desirepath-live-")) : "";
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
    if (dbDir) rmSync(dbDir, { recursive: true, force: true });
  });

  it("learns each scenario, then replays it without a model", async () => {
    out(
      `jev ranker: ${process.env["TYPESAFE_API_KEY"] ? "enabled" : "disabled (no TYPESAFE_API_KEY)"}`,
    );
    const rows = await runDemo({
      env: process.env,
      baseUrl: h.server.baseUrl,
      dbDir,
      newPage: () => h.newPage(),
      report: out,
    });
    for (const row of rows.filter((r) => r.run === 2)) {
      expect(row.result.success, row.scenario).toBe(true);
      const scenario = SCENARIOS.find((s) => s.name === row.scenario);
      if (!scenario?.replayMayAskModel) expect(row.result.llmCalls, row.scenario).toBe(0);
    }
  }, 600_000);
});
