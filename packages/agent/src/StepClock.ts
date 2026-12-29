/** What a run stands still for: a model, the page, or its own look at the page. */
export type Phase = "planner" | "jev" | "act" | "settle" | "look" | "proof";

/** Wall time per executed step (decision + action + settle), and per phase of the run. */
export class StepClock {
  readonly laps: number[] = [];
  /** Work that runs beside something else only counts for as long as it is waited for. */
  readonly phases: Partial<Record<Phase, number>> = {};
  private last = performance.now();

  lap(): void {
    const now = performance.now();
    this.laps.push(Math.round(now - this.last));
    this.last = now;
  }

  async during<T>(phase: Phase, work: Promise<T>): Promise<T> {
    const started = performance.now();
    try {
      return await work;
    } finally {
      const spent = performance.now() - started;
      this.phases[phase] = Math.round((this.phases[phase] ?? 0) + spent);
    }
  }
}
