import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createDefaultDeps, DEFAULT_MODEL_ID, loadEnvFile } from "@desirepath/agent";
import { chromium } from "playwright";
import { AgentNavigator } from "./agentNavigator.js";
import { Budget } from "./budget.js";
import { LlmOfferExtractor } from "./extractor.js";
import { guardContext } from "./guard.js";
import { loadInput } from "./input.js";
import { renderReport } from "./report.js";
import { runResearch } from "./runResearch.js";
import { ResultStore } from "./store.js";

const PAUSE_BETWEEN_LOADS_MS = 2_000;

const say = (line: string) => void process.stdout.write(`${line}\n`);

async function main(args: string[]): Promise<void> {
  const [inputArg, outputArg] = args;
  if (!inputArg || !outputArg) throw new Error("usage: pnpm research <input.json> <output.md>");
  const from = process.env["INIT_CWD"] ?? process.cwd();
  const output = resolve(from, outputArg);
  const input = await loadInput(resolve(from, inputArg));
  loadEnvFile();
  const budget = new Budget(input.limits);
  // Before the providers are built, so that all their requests are metered.
  const restoreFetch = budget.meterFetch();
  const { deps } = createDefaultDeps({ env: process.env });
  const anthropic = createAnthropic({ apiKey: process.env["ANTHROPIC_API_KEY"] ?? "" });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ locale: "de-DE" });
    await guardContext(context, PAUSE_BETWEEN_LOADS_MS);
    const navigator = new AgentNavigator({
      page: await context.newPage(),
      deps,
      config: { dbPath: `${output}.graph.db`, maxSteps: 12 },
    });
    const write = (run: Parameters<typeof renderReport>[1]) =>
      writeFile(output, renderReport(input, run, today));
    const run = await runResearch(input, {
      navigator,
      extractor: new LlmOfferExtractor(anthropic(DEFAULT_MODEL_ID)),
      store: new ResultStore(`${output}.results.jsonl`),
      budget,
      today,
      log: say,
      onProgress: write,
    });
    await write(run);
    say(`${run.stoppedBy ?? "done"}; ${run.usd.toFixed(3)} USD; report: ${output}`);
  } finally {
    restoreFetch();
    await browser.close();
  }
}

await main(process.argv.slice(2));
