import type { ConfirmFn } from "./irreversible.js";
import { ContentWait } from "./ContentWait.js";
import { ClickGate } from "./ClickGate.js";
import { PageLog } from "./done/PageLog.js";
import { placeholderMask } from "./privacy/privateDeps.js";
import type { ValueMask } from "./script/ValueMask.js";
import { StateUrlLog } from "./StateUrlLog.js";
import { StepClock } from "./StepClock.js";
import type { Logger } from "@desirepath/decision";

/**
 * Per-run state shared by the replayer, the cascade loop and recovery: the URL log, step timings
 * and the irreversible-click gate with its denials (docs/decisions/009-ocr-visual-text.md).
 */
export type RunCollectors = {
  urls: StateUrlLog;
  clock: StepClock;
  gate: ClickGate;
  /** Scripts the model may still write in this run, recovery included. */
  scripts: { left: number };
  /** A step was done that no replay could repeat. */
  gap: { open: boolean };
  pages: PageLog;
  /** Puts names in place of the run's variable values. */
  mask: ValueMask;
  content: ContentWait;
};

const MAX_SCRIPTS_PER_RUN = 6;

export function createCollectors(args: {
  confirm?: ConfirmFn;
  logger: Logger;
  variables: Readonly<Record<string, string>>;
}): RunCollectors {
  return {
    urls: new StateUrlLog(),
    clock: new StepClock(),
    gate: new ClickGate({ confirm: args.confirm, logger: args.logger }),
    scripts: { left: MAX_SCRIPTS_PER_RUN },
    gap: { open: false },
    pages: new PageLog(),
    mask: placeholderMask(args.variables),
    content: new ContentWait(),
  };
}
