import type { Page } from "playwright";
import type { Logger } from "@desirepath/decision";
import type { AgentConfig } from "./config.js";
import type { ContentWait } from "./ContentWait.js";
import { Executor } from "./Executor.js";
import type { ValueMask } from "./script/ValueMask.js";
import type { SecretAddresses } from "./SecretAddresses.js";
import type { StartPage } from "./StartPage.js";
import type { StepClock } from "./StepClock.js";
import { StepActor } from "./StepActor.js";

/** One StepActor wired from config (shared by the replayer and the cascade loop). */
export function buildStepActor(
  page: Page,
  config: AgentConfig,
  extras: {
    logger: Logger;
    mask: ValueMask;
    content: ContentWait;
    start: StartPage;
    secrets: SecretAddresses;
    clock?: StepClock;
  },
): StepActor {
  return new StepActor({
    page,
    executor: new Executor(page, extras.mask, extras.start, extras.secrets),
    timeouts: config.timeouts,
    settle: config.settle,
    logger: extras.logger,
    clock: extras.clock,
    content: extras.content,
  });
}
