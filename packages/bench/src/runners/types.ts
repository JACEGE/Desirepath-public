import type { Page } from "playwright";
import type { Task } from "../tasks/types.js";

export const LIMITS = { maxSteps: 40, runMs: 120_000, viewport: { width: 1280, height: 720 } };

/** What a system reports about itself after one goal; success is decided separately by the checker. */
export type AgentOutcome = {
  /** The system's own claim that the goal was reached (not used for success). */
  claimedDone: boolean;
  steps: number;
  /** Steps by deciding rung (desirepath only). */
  rungs?: Record<string, number>;
  /** What the run waited for, in ms per phase (desirepath only). */
  phaseMs?: Record<string, number>;
  /** Why it could not simply repeat, and why nothing was learned (desirepath only). */
  repeat?: { stopped?: string | undefined; notKept?: string | undefined };
  reason: string;
  /** Goal start to finish; browser launch and the first page load are excluded. */
  wallMs: number;
};

export type RunContext = {
  task: Task;
  /** Page already on the start URL. */
  page: Page;
  /** CDP endpoint of the same browser (for Stagehand). */
  cdpUrl: string;
  /** Throwaway directory for this repetition's graph DB / cache. */
  stateDir: string;
};

/** Irreversible-gate callback: allows only a click whose text matches the task's named action. */
export function allowOnly(allow: RegExp) {
  return async (a: {
    kind: string;
    target?: { visibleText?: string; label?: string; name?: string };
  }): Promise<boolean> =>
    a.kind === "click" &&
    allow.test(a.target?.visibleText ?? a.target?.label ?? a.target?.name ?? "");
}
