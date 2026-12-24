import { readArrived } from "./arrivedBody.js";
import {
  ANTHROPIC_HOST,
  bookAnswer,
  bookCancelled,
  JEV_HOST,
  type PaidRequest,
  type Sinks,
} from "./bookRequest.js";

/** One request is never expected to cost more than this (reserve checked before each call). */
const PER_REQUEST_RESERVE_USD = 0.05;
const PAID_HOSTS: ReadonlySet<string> = new Set([ANTHROPIC_HOST, JEV_HOST]);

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

const isCancelled = (init: Parameters<typeof fetch>[1]): boolean => init?.signal?.aborted === true;

export function installMeteredFetch(sinks: Sinks): {
  settle: () => Promise<void>;
  restore: () => void;
} {
  const original = globalThis.fetch;
  const pending = new Set<Promise<void>>();

  const book = async (request: PaidRequest, response: Response, init: RequestInit | undefined) => {
    const { text, complete } = await readArrived(response);
    if (!complete && isCancelled(init)) bookCancelled(request, text, sinks);
    else bookAnswer(request, { body: complete ? text : "", ok: response.ok }, sinks);
  };

  const metered: typeof fetch = async (input, init) => {
    const host = hostOf(input);
    if (!PAID_HOSTS.has(host) || isCancelled(init)) return original(input, init);
    sinks.ledger.assertRoom(PER_REQUEST_RESERVE_USD);
    const request = { host, chars: sizeOf(init) };
    const sent = host === ANTHROPIC_HOST ? patchBody(init) : init;
    const response = await original(input, sent).catch((error: unknown) => {
      if (isCancelled(init)) bookCancelled(request, "", sinks);
      throw error;
    });
    const job = book(request, response.clone(), init);
    pending.add(job);
    void job.finally(() => pending.delete(job));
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
