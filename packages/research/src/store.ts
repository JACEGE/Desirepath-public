import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import type { Item, Shop } from "./input.js";
import { OfferSchema } from "./offer.js";

export const PairResultSchema = z.object({
  key: z.string(),
  itemId: z.string(),
  shop: z.string(),
  /** "failed" is tried again on resume; "ok" and "blocked" are final. */
  status: z.enum(["ok", "blocked", "failed"]),
  reason: z.string(),
  offers: z.array(OfferSchema),
});

export type PairResult = z.infer<typeof PairResultSchema>;

/** Changes when the item, the shop or the destination does, so stale results are not reused. */
export function pairKey(item: Item, shop: Shop, destination: string): string {
  const hash = createHash("sha256").update(JSON.stringify([item, shop, destination]));
  return hash.digest("hex").slice(0, 16);
}

/** One JSON line per finished item and shop, appended at once so an interrupted run resumes. */
export class ResultStore {
  private readonly results = new Map<string, PairResult>();

  constructor(private readonly path: string) {
    if (!existsSync(path)) return;
    for (const line of readFileSync(path, "utf8").split("\n")) {
      if (line.trim() === "") continue;
      const parsed = PairResultSchema.safeParse(safeJson(line));
      if (parsed.success) this.results.set(parsed.data.key, parsed.data);
    }
  }

  get(key: string): PairResult | undefined {
    return this.results.get(key);
  }

  save(result: PairResult): void {
    appendFileSync(this.path, `${JSON.stringify(result)}\n`);
    this.results.set(result.key, result);
  }
}

/** A line cut off by an interruption is ignored. */
function safeJson(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}
