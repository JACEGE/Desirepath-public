import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { BudgetExceededError } from "./BudgetExceededError.js";

const EntrySchema = z.object({
  at: z.string(),
  host: z.string(),
  usd: z.number().nonnegative(),
  /** true when the response had no usage and a conservative estimate was booked */
  estimated: z.boolean(),
});
export type LedgerEntry = z.infer<typeof EntrySchema>;

/**
 * Persistent API-cost ledger (JSON lines, one entry per paid request, appended immediately so an
 * interruption loses nothing). The cap is checked before every run and before every request.
 */
export class CostLedger {
  private spent = 0;

  constructor(
    private readonly path: string,
    readonly capUsd: number,
  ) {
    mkdirSync(dirname(path), { recursive: true });
    if (!existsSync(path)) return;
    for (const line of readFileSync(path, "utf8").split("\n")) {
      if (line.trim() === "") continue;
      this.spent += EntrySchema.parse(JSON.parse(line)).usd;
    }
  }

  get totalUsd(): number {
    return this.spent;
  }

  get remainingUsd(): number {
    return Math.max(0, this.capUsd - this.spent);
  }

  /** Throws unless `reserveUsd` more fits under the cap. */
  assertRoom(reserveUsd: number): void {
    if (this.spent + reserveUsd > this.capUsd)
      throw new BudgetExceededError(this.spent, this.capUsd);
  }

  record(entry: Omit<LedgerEntry, "at">): void {
    const full: LedgerEntry = { at: new Date().toISOString(), ...entry };
    appendFileSync(this.path, `${JSON.stringify(full)}\n`);
    this.spent += entry.usd;
  }
}
