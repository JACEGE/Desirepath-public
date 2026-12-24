import type { StepObjection } from "@desirepath/core";
import { stepText } from "@desirepath/decision";

/** What speaks against the run so far: shared by its checks, the prompt and the gate before final steps. */
export class Contradictions {
  /** Objections to planned steps that are not settled yet. */
  steps: readonly StepObjection[] = [];
  /** Parts of the task something else was done for, as the last check of all parts found. */
  private found: readonly string[] = [];
  private foundAt = 0;
  private raised = false;

  /** Something was contradicted in this run, settled or not. */
  get everRaised(): boolean {
    return this.raised;
  }

  get parts(): readonly string[] {
    return this.found;
  }

  raise(objections: readonly StepObjection[]): void {
    this.steps = [...this.steps, ...objections];
    this.raised = true;
  }

  /** The newest check of all parts replaces the one before; `done` = steps done by then. */
  noteParts(parts: readonly string[], done: number): void {
    this.found = parts;
    this.foundAt = done;
    this.raised ||= parts.length > 0;
  }

  stepsSince(done: number): number {
    return Math.max(0, done - this.foundAt);
  }

  /** Nothing speaks against the run any more. */
  settle(): void {
    this.steps = [];
    this.found = [];
  }

  /** In words, if anything is open. */
  get reason(): string | undefined {
    const steps = this.steps.map((o) => `the step ${stepText(o.step)} seems wrong`);
    const all = [...this.found, ...steps];
    return all.length === 0 ? undefined : all.join("; ");
  }
}
