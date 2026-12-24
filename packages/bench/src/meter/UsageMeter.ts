import { addUsage, anthropicCost, jevCost, NO_USAGE, type TokenUsage } from "./pricing.js";

/** What one run consumed, measured at the HTTP layer (the same for every system under test). */
export type RunUsage = TokenUsage & {
  llmCalls: number;
  jevCalls: number;
  jevInputTokens: number;
  costUsd: number;
  /** requests whose usage was missing and had to be estimated */
  estimatedCalls: number;
};

const EMPTY: RunUsage = {
  ...NO_USAGE,
  llmCalls: 0,
  jevCalls: 0,
  jevInputTokens: 0,
  costUsd: 0,
  estimatedCalls: 0,
};

/** Accumulates the usage of the requests made between `begin()` and `end()`. */
export class UsageMeter {
  private current: RunUsage = { ...EMPTY };

  begin(): void {
    this.current = { ...EMPTY };
  }

  /** Totals so far (also what `end()` returns). */
  peek(): RunUsage {
    return this.current;
  }

  end(): RunUsage {
    return this.current;
  }

  addAnthropic(usage: TokenUsage, estimated: boolean): number {
    const usd = anthropicCost(usage);
    this.current = {
      ...this.current,
      ...addUsage(this.current, usage),
      llmCalls: this.current.llmCalls + 1,
      costUsd: this.current.costUsd + usd,
      estimatedCalls: this.current.estimatedCalls + (estimated ? 1 : 0),
    };
    return usd;
  }

  addJev(inputTokens: number, estimated: boolean): number {
    const usd = jevCost(inputTokens);
    this.current = {
      ...this.current,
      jevCalls: this.current.jevCalls + 1,
      jevInputTokens: this.current.jevInputTokens + inputTokens,
      costUsd: this.current.costUsd + usd,
      estimatedCalls: this.current.estimatedCalls + (estimated ? 1 : 0),
    };
    return usd;
  }
}
