import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "vitest";
import { splitInvalid } from "./invalid.js";
import { renderTables } from "./report.js";
import { RunStore } from "./store/RunStore.js";
import { TASKS } from "./tasks/index.js";

const ROOT = new URL("../", import.meta.url).pathname;

// `pnpm bench:report`: renders results/<BENCH_FILES, comma separated> into results/tables.md (offline).
// Invalid smoke cells (src/invalid.ts) are left out of the tables and listed at the end.
it.skipIf(process.env["DESIREPATH_BENCH_REPORT"] !== "1")("render report tables", () => {
  const files = (process.env["BENCH_FILES"] ?? "runs.jsonl").split(",");
  const loaded = Object.fromEntries(
    files.map((f) => [f, [...new RunStore(join(ROOT, "results", f)).all()]]),
  );
  const { valid, invalid } = splitInvalid(loaded);
  const ids = TASKS.map((t) => t.id);
  const notes = invalid
    .map((i) => `- ${i.record.task} / ${i.record.system} run ${i.record.run}: ${i.reason}`)
    .join("\n");
  writeFileSync(
    join(ROOT, "results", "tables.md"),
    `${renderTables(valid, ids)}\n### Invalid cells (excluded)\n\n${notes || "none"}\n`,
  );
});
