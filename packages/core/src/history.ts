import { z } from "zod";

/** One executed step of the current run, as shown to the decision model. Never holds real values. */
export const HistoryEntrySchema = z.object({
  kind: z.enum(["click", "fill", "select"]),
  role: z.string(),
  name: z.string(),
  /** Variable placeholder that was typed, e.g. "%username%". */
  placeholder: z.string().optional(),
  outcome: z.enum(["state changed", "no visible change"]),
});
export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;
