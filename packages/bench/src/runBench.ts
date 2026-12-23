import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { loadEnvFile } from "@desirepath/agent";
import { CostLedger } from "./meter/CostLedger.js";
import { installMeteredFetch } from "./meter/installFetch.js";
import { UsageMeter } from "./meter/UsageMeter.js";
import { planBlocks, type Block } from "./plan.js";
import { runOne, type Shared } from "./runOne.js";
import { setupDesirepath } from "./runners/runDesirepath.js";
import { SYSTEMS, type RunRecord, type SystemId } from "./store/record.js";
import { RunStore } from "./store/RunStore.js";
import { HOLDOUT } from "./tasks/holdout.js";
import { TASKS } from "./tasks/index.js";
import { FRAME_PORT, LOCAL_PORT, startLocalServers } from "./tasks/localServer.js";

const ROOT = new URL("../", import.meta.url).pathname;
const PAUSE_MS = 3000;
const CDP_PORT = 9333;
/** Reserve asked from the ledger before each run; raised to 1.5x the most expensive run seen so far. */
const MIN_RUN_RESERVE_USD = 0.05;

const list = (v: string | undefined): string[] | undefined => v?.split(",").map((s) => s.trim());
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const line = (r: RunRecord, total: number): string =>
  `${r.task} ${r.system} rep${r.rep} run${r.run}: ${r.success ? "OK" : "FAIL"} ${r.wallMs}ms ` +
  `llm=${r.llmCalls} jev=${r.jevCalls} $${r.costUsd.toFixed(4)} (total $${total.toFixed(3)}) ` +
  `${r.success ? "" : (r.failureReason ?? "")}`;

/** Prepares the state dir of a block: a block without a stored cold run starts from scratch. */
function prepareState(store: RunStore, b: Block): string {
  const dir = join(ROOT, ".bench-state", b.task.id, String(b.rep), b.system);
  const coldDone = store.has({ task: b.task.id, system: b.system, rep: b.rep, run: 1 });
  if (!coldDone && existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
}

function setup(env: NodeJS.ProcessEnv, apiKey: string) {
  const ledger = new CostLedger(
    join(ROOT, "results", "ledger.jsonl"),
    Number(env["BENCH_CAP_USD"] ?? 5),
  );
  const meter = new UsageMeter();
  const fetchHook = installMeteredFetch({ meter, ledger });
  return { ledger, meter, fetchHook, desirepath: setupDesirepath(env), anthropicKey: apiKey };
}

/**
 * Runs the planned blocks (resumes: stored runs are skipped). Every run first asks the persistent ledger
 * for room (5.00 USD hard cap by default), every request checks it again in the metered fetch.
 * Settings from the environment: BENCH_REPS, BENCH_TASKS, BENCH_SYSTEMS, BENCH_FILE, BENCH_CAP_USD;
 * BENCH_LANE=n shifts all ports so several processes can run side by side (give each its own BENCH_FILE and
 * BENCH_TASKS; use it for development, not for published timings);
 * BENCH_HOLDOUT=1 selects the hold-out tasks instead of the default ones (never both).
 */
export async function runBench(env: NodeJS.ProcessEnv): Promise<void> {
  loadEnvFile();
  const apiKey = env["ANTHROPIC_API_KEY"] ?? "";
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
  const store = new RunStore(join(ROOT, "results", env["BENCH_FILE"] ?? "runs.jsonl"));
  const base = setup(env, apiKey);
  const lane = Number(env["BENCH_LANE"] ?? 0);
  const servers = await startLocalServers({
    local: LOCAL_PORT + 2 * lane,
    frame: FRAME_PORT + 2 * lane,
  });
  const shared: Shared = {
    ...base,
    taskContext: { localBase: servers.localBase, frameBase: servers.frameBase },
    cdpPort: CDP_PORT + lane,
  };
  const ids = list(env["BENCH_TASKS"]);
  const blocks = planBlocks({
    tasks: (env["BENCH_HOLDOUT"] === "1" ? HOLDOUT : TASKS).filter(
      (t) => !ids || ids.includes(t.id),
    ),
    reps: Number(env["BENCH_REPS"] ?? 5),
    systems: (list(env["BENCH_SYSTEMS"]) ?? [...SYSTEMS]) as SystemId[],
  });
  let maxRun = MIN_RUN_RESERVE_USD / 1.5;
  try {
    for (const b of blocks) {
      const stateDir = prepareState(store, b);
      for (const run of b.runs) {
        if (store.has({ task: b.task.id, system: b.system, rep: b.rep, run })) continue;
        base.ledger.assertRoom(maxRun * 1.5);
        const spec = { task: b.task, system: b.system, rep: b.rep, run, stateDir };
        const rec = await runOne(spec, shared);
        store.append(rec);
        maxRun = Math.max(maxRun, rec.costUsd);
        process.stdout.write(`${line(rec, base.ledger.totalUsd)}\n`);
        await sleep(PAUSE_MS);
      }
    }
  } finally {
    const warnings = [...new Set(base.desirepath.warnings)];
    if (warnings.length > 0) process.stdout.write(`desirepath warnings: ${warnings.join(" | ")}\n`);
    base.fetchHook.restore();
    await servers.close();
  }
}
