import type { ConfirmFn } from "./irreversible.js";
import { ClickGate } from "./ClickGate.js";
import { StateUrlLog } from "./StateUrlLog.js";
import { StepClock } from "./StepClock.js";
import type { Logger } from "@desirepath/decision";

/**
 * Per-run state shared by the replayer, the cascade loop and recovery: the URL log, step timings
 * and the irreversible-click gate with its denials (docs/decisions/009-ocr-visual-text.md).
 */
export type RunCollectors = { urls: StateUrlLog; clock: StepClock; gate: ClickGate };

export function createCollectors(args: { confirm?: ConfirmFn; logger: Logger }): RunCollectors {
  return {
    urls: new StateUrlLog(),
    clock: new StepClock(),
    gate: new ClickGate({ confirm: args.confirm, logger: args.logger }),
  };
}
