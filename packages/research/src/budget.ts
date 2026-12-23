import { z } from "zod";

/** USD per million tokens (Haiku 5.5 up to 100k-token prompts; see bench/src/meter/pricing.ts). */
const HAIKU = { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 };
const JEV_INPUT_PER_M = 0.042;

const tokens = z.number().default(0);
const UsageSchema = z.object({
  usage: z.object({
    input_tokens: tokens,
    output_tokens: tokens,
    cache_read_input_tokens: z.number().nullish(),
    cache_creation_input_tokens: z.number().nullish(),
  }),
});

/** Cost of one Anthropic or Jev response body; 0 when it carries no usage. */
export function responseCost(host: string, body: unknown): number {
  const parsed = UsageSchema.safeParse(body);
  if (!parsed.success) return 0;
  const u = parsed.data.usage;
  if (host === "api.typesafe.ai") return (u.input_tokens * JEV_INPUT_PER_M) / 1e6;
  return (
    (u.input_tokens * HAIKU.input +
      u.output_tokens * HAIKU.output +
      (u.cache_read_input_tokens ?? 0) * HAIKU.cacheRead +
      (u.cache_creation_input_tokens ?? 0) * HAIKU.cacheWrite) /
    1e6
  );
}

/** Time and money limit of one run. `signal` aborts when either is used up. */
export class Budget {
  private spent = 0;
  private readonly cost = new AbortController();
  readonly signal: AbortSignal;

  constructor(private readonly limits: { maxMinutes: number; maxUsd: number }) {
    this.signal = AbortSignal.any([
      AbortSignal.timeout(Math.round(limits.maxMinutes * 60_000)),
      this.cost.signal,
    ]);
  }

  get usd(): number {
    return this.spent;
  }

  add(usd: number): void {
    this.spent += usd;
    if (this.spent >= this.limits.maxUsd) this.cost.abort(new Error("cost limit"));
  }

  /** Why the run has to stop, or undefined. */
  exhausted(): string | undefined {
    if (!this.signal.aborted) return undefined;
    return this.cost.signal.aborted
      ? `cost limit of ${this.limits.maxUsd} USD reached`
      : `time limit of ${this.limits.maxMinutes} minutes reached`;
  }

  /**
   * Books every Anthropic and Jev response made through globalThis.fetch (agent and extractor) and
   * refuses new ones once the budget is used up. Returns the restore function.
   */
  meterFetch(): () => void {
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const { host } = new URL(input instanceof Request ? input.url : input);
      const paid = host === "api.anthropic.com" || host === "api.typesafe.ai";
      if (paid) this.signal.throwIfAborted();
      const response = await original(input, init);
      if (paid) {
        const body: unknown = await response
          .clone()
          .json()
          .catch(() => undefined);
        this.add(responseCost(host, body));
      }
      return response;
    };
    return () => {
      globalThis.fetch = original;
    };
  }
}
