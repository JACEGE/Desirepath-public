import type { PartChecker, PartCheckRequest, PartFinding } from "@desirepath/core";

/** Differs from look to look although the page is the same, and says nothing about the task. */
const OF_THE_LOOK = new Set(["id", "box"]);
const lasting = (key: string, value: unknown): unknown =>
  OF_THE_LOOK.has(key) ? undefined : value;

type Ahead = { question: string; findings: Promise<PartFinding[]> };

/** The part checker, which can be asked ahead: the answer serves the next check, if that asks the same. */
export class PartsAhead implements PartChecker {
  private ahead: Ahead | undefined;

  constructor(private readonly checker: PartChecker) {}

  ask(request: PartCheckRequest, signal: AbortSignal): Promise<PartFinding[]> {
    const question = JSON.stringify(request, lasting);
    if (this.ahead?.question !== question) {
      this.ahead = { question, findings: this.checker.check(request, signal) };
    }
    return this.ahead.findings;
  }

  /** An answer counts once: it may be mistaken, and whoever checks again wants to know. */
  check(request: PartCheckRequest, signal: AbortSignal): Promise<PartFinding[]> {
    const { ahead } = this;
    this.ahead = undefined;
    const isKnown = ahead?.question === JSON.stringify(request, lasting);
    return isKnown ? ahead.findings : this.checker.check(request, signal);
  }
}
