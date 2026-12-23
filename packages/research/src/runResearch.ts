import type { Budget } from "./budget.js";
import type { ResearchInput, Shop, Item } from "./input.js";
import { PairResearch, type PairDeps, type PairOutcome } from "./pairResearch.js";
import { pairKey, type PairResult, type ResultStore } from "./store.js";

export type ResearchDeps = Omit<PairDeps, "signal"> & {
  budget: Budget;
  store: ResultStore;
  log: (line: string) => void;
  /** Called after every finished item and shop, so a report exists at any time. */
  onProgress: (run: RunState) => Promise<void>;
};

export type RunState = {
  results: PairResult[];
  /** Why the run ended early; undefined = everything was looked at. */
  stoppedBy?: string;
  usd: number;
};

async function lookUp(
  research: PairResearch,
  item: Item,
  shop: Shop,
  budget: Budget,
): Promise<PairOutcome | undefined> {
  try {
    const outcome = await research.run(item, shop);
    // A pair cut short by a limit is not saved, so a later run does it properly.
    return budget.exhausted() ? undefined : outcome;
  } catch (error) {
    if (budget.exhausted()) return undefined;
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    return { status: "failed", reason: reason ?? "error", offers: [] };
  }
}

/** Items × shops, one after the other, within the limits. */
export async function runResearch(input: ResearchInput, deps: ResearchDeps): Promise<RunState> {
  const { budget, store, log } = deps;
  const research = new PairResearch(input, { ...deps, signal: budget.signal });
  const run: RunState = { results: [], usd: 0 };
  const blocked = new Set<string>();
  for (const item of input.items) {
    for (const shop of input.shops) {
      const key = pairKey(item, shop, input.destination);
      const saved = store.get(key);
      let result = saved && saved.status !== "failed" ? saved : undefined;
      if (!result && !blocked.has(shop.name)) {
        run.stoppedBy = budget.exhausted();
        const outcome = run.stoppedBy ? undefined : await lookUp(research, item, shop, budget);
        if (!outcome) {
          run.stoppedBy = budget.exhausted();
          continue;
        }
        result = { key, itemId: item.id, shop: shop.name, ...outcome };
        store.save(result);
        log(`${item.id} @ ${shop.name}: ${result.status}, ${result.offers.length} offer(s)`);
      }
      if (!result) continue;
      if (result.status === "blocked") blocked.add(shop.name);
      run.results.push(result);
      run.usd = budget.usd;
      await deps.onProgress(run);
    }
  }
  run.usd = budget.usd;
  return run;
}
