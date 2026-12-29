import { readFileSync } from "node:fs";
import "../packages/research/register.mjs";

const { renderAhead } = await import("../packages/bench/src/ahead/aheadReport.ts");
const { phaseTable } = await import("../packages/bench/src/phaseReport.ts");
const { repeatTable } = await import("../packages/bench/src/repeatReport.ts");
const { RunRecordSchema } = await import("../packages/bench/src/store/record.ts");

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("usage: node scripts/look-ahead.mjs packages/bench/results/<file>.jsonl ...");
  process.exit(1);
}
for (const file of files) {
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
  const records = lines.map((line) => RunRecordSchema.parse(JSON.parse(line)));
  const phases = phaseTable(records) ?? "No run in the file tells.";
  const lost = repeatTable(records) ?? "All ran alone, or no run in the file tells.";
  console.log(
    `${file}\n\nWhere the seconds go, mean per run:\n\n${phases}\n\nWhy repeats needed Haiku:\n\n${lost}\n\n${renderAhead(records)}\n`,
  );
}
