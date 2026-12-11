import type { StateUrlLog } from "./StateUrlLog.js";
import type { StepClock } from "./StepClock.js";

/** Per-run observers shared by the replayer and the cascade loop (URL log, step timings). */
export type RunCollectors = { urls?: StateUrlLog; clock?: StepClock };
