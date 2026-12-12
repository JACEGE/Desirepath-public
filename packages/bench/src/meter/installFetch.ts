import type { CostLedger } from "./CostLedger.js";
import { parseAnthropicUsage, parseJevInputTokens } from "./parseUsage.js";
import { estimateUsage } from "./pricing.js";
import type { UsageMeter } from "./UsageMeter.js";

/** One request is never expected to cost more than this (reserve checked before each call). */
const PER_REQUEST_RESERVE_USD = 0.05;
const JEV_ESTIMATE_TOKENS = 4000;

/** Rewrites Anthropic request bodies while set (used for documented Stagehand integration workarounds). */
export const requestPatch: {
  anthropic?: (body: Record<string, unknown>) => Record<string, unknown>;
} = {};

function patchBody(init: Parameters<typeof fetch>[1]): Parameters<typeof fetch>[1] {
  if (!requestPatch.anthropic || typeof init?.body !== "string") return init;
  const body = requestPatch.anthropic(JSON.parse(init.body) as Record<string, unknown>);
  return { ...init, body: JSON.stringify(body) };
}

const hostOf = (input: Parameters<typeof fetch>[0]): string => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return new URL(url).host;
};

const sizeOf = (init: Parameters<typeof fetch>[1]): number =>
  typeof init?.body === "string" ? init.body.length : 0;

async function book(
  host: string,
  response: Response,
  size: number,
  sinks: { meter: UsageMeter; ledger: CostLedger },
): Promise<void> {
  const body = await response.text().catch(() => "");
  if (host === "api.anthropic.com") {
    const parsed = parseAnthropicUsage(body);
    const usage = parsed ?? estimateUsage(size);
    const usd = sinks.meter.addAnthropic(usage, parsed === undefined && response.ok);
    sinks.ledger.record({ host, usd, estimated: parsed === undefined && response.ok });
    return;
  }
  const tokens = parseJevInputTokens(body);
  const usd = sinks.meter.addJev(tokens ?? JEV_ESTIMATE_TOKENS);
  sinks.ledger.record({ host, usd, estimated: tokens === undefined });
}

/**
 * Wraps globalThis.fetch so every Anthropic and Jev request is metered and booked in the ledger,
 * whichever system made it (desirepath, Stagehand and the AI SDK all use the global fetch).
 * The response is cloned and read in the background; the caller gets the original untouched.
 * `settle()` waits for the bookings still running (call it before reading the meter), `restore()`
 * puts the previous fetch back.
 */
export function installMeteredFetch(sinks: { meter: UsageMeter; ledger: CostLedger }): {
  settle: () => Promise<void>;
  restore: () => void;
} {
  const original = globalThis.fetch;
  const pending = new Set<Promise<void>>();
  const metered: typeof fetch = async (input, init) => {
    const host = hostOf(input);
    const paid = host === "api.anthropic.com" || host === "api.typesafe.ai";
    if (paid) sinks.ledger.assertRoom(PER_REQUEST_RESERVE_USD);
    const patched = host === "api.anthropic.com" ? patchBody(init) : init;
    const response = await original(input, patched);
    if (paid) {
      const job = book(host, response.clone(), sizeOf(init), sinks);
      pending.add(job);
      void job.finally(() => pending.delete(job));
    }
    return response;
  };
  globalThis.fetch = metered;
  return {
    settle: async () => {
      await Promise.allSettled(pending);
    },
    restore: () => {
      globalThis.fetch = original;
    },
  };
}
