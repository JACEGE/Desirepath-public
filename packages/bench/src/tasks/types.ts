import type { Page } from "playwright";

/** Verdict of an independent checker on the final page state (never the agent's own claim). */
export type CheckResult = { ok: boolean; detail: string };

/** Base URLs of the local fixture server (two origins, so one frame is cross-origin). */
export type TaskContext = { localBase: string; frameBase: string };

export type Task = {
  id: string;
  title: string;
  /** Site under test, for the report. */
  site: string;
  startUrl(ctx: TaskContext): string;
  /** The same text goes to every system. */
  goal: string;
  /** Values for form fields by name; the same map goes to every system. */
  variables: Readonly<Record<string, string>>;
  /** Irreversible-action gate: only a click whose target text matches this is allowed. */
  allow: RegExp;
  /** Poll the checker during the run to learn when the target was first visible ("who finds it sooner"). */
  trackFirst?: boolean;
  /** Served by the local fixture server. */
  local?: boolean;
  check(page: Page): Promise<CheckResult>;
};

export const pass = (detail: string): CheckResult => ({ ok: true, detail });
export const fail = (detail: string): CheckResult => ({ ok: false, detail });
