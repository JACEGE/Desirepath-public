import { it } from "vitest";
import { runBench } from "./runBench.js";

// `pnpm bench` only (DESIREPATH_BENCH=1): real sites, real API keys, real money (hard cap in the ledger).
it.skipIf(process.env["DESIREPATH_BENCH"] !== "1")(
  "benchmark",
  () => runBench(process.env),
  24 * 3600_000,
);
