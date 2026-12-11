import type { DecidedBy, DecisionModel, DecisionRequest, DecisionResult } from "@desirepath/core";
import { OperationAbortedError } from "@desirepath/core";
import { type Logger, silentLogger } from "./logger.js";
import { DEFAULT_THRESHOLDS } from "./thresholds.js";

export type Rung = {
  name: DecidedBy;
  model: DecisionModel;
  /** Overrides the default threshold for this rung's name. */
  threshold?: number;
};

export type DecisionCascadeOptions = {
  rungs: readonly Rung[];
  logger?: Logger;
};

/**
 * Composite DecisionModel: asks each rung in order and returns the first confident choice.
 * A rung that answers "none", is below its threshold, or throws is logged and skipped;
 * only an abort stops the cascade.
 */
export class DecisionCascade implements DecisionModel {
  private readonly rungs: readonly Rung[];
  private readonly logger: Logger;

  constructor(options: DecisionCascadeOptions) {
    this.rungs = options.rungs;
    this.logger = options.logger ?? silentLogger;
  }

  async decide(req: DecisionRequest, signal: AbortSignal): Promise<DecisionResult> {
    const reasons: string[] = [];
    for (const rung of this.rungs) {
      if (signal.aborted) throw new OperationAbortedError("Decision aborted");
      const outcome = await this.ask(rung, req, signal);
      if (outcome.kind === "choice") return outcome.result;
      reasons.push(`${rung.name}: ${outcome.reason}`);
    }
    return { kind: "none", reason: reasons.join("; ") || "no rungs configured" };
  }

  private async ask(
    rung: Rung,
    req: DecisionRequest,
    signal: AbortSignal,
  ): Promise<{ kind: "choice"; result: DecisionResult } | { kind: "fell"; reason: string }> {
    try {
      const result = await rung.model.decide(req, signal);
      if (result.kind === "none") return this.fall(rung, result.reason);
      const threshold = rung.threshold ?? DEFAULT_THRESHOLDS[rung.name];
      if (result.confidence < threshold) {
        return this.fall(rung, `confidence ${result.confidence} < ${threshold}`);
      }
      return { kind: "choice", result };
    } catch (error) {
      if (signal.aborted) throw new OperationAbortedError("Decision aborted", { cause: error });
      return this.fall(rung, `error: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private fall(rung: Rung, reason: string): { kind: "fell"; reason: string } {
    this.logger.warn(`rung ${rung.name} fell through`, { reason });
    return { kind: "fell", reason };
  }
}
