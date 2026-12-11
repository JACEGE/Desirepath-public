/** Wall time per executed step (decision + action + settle): one lap per completed action. */
export class StepClock {
  readonly laps: number[] = [];
  private last = performance.now();

  lap(): void {
    const now = performance.now();
    this.laps.push(Math.round(now - this.last));
    this.last = now;
  }
}
