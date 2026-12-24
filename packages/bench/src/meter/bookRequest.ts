import type { CostLedger } from "./CostLedger.js";
import { arrivedAnswerChars, parseAnthropicUsage, parseJevInputTokens } from "./parseUsage.js";
import {
  estimatePrompt,
  estimateTokens,
  estimateUsage,
  NO_USAGE,
  type TokenUsage,
} from "./pricing.js";
import type { UsageMeter } from "./UsageMeter.js";

export const ANTHROPIC_HOST = "api.anthropic.com";
export const JEV_HOST = "api.typesafe.ai";
const JEV_ESTIMATE_TOKENS = 4000;

export type Sinks = { meter: UsageMeter; ledger: CostLedger };
export type PaidRequest = { host: string; chars: number };

function enter({ host }: PaidRequest, usage: TokenUsage, estimated: boolean, sinks: Sinks): void {
  const usd =
    host === ANTHROPIC_HOST
      ? sinks.meter.addAnthropic(usage, estimated)
      : sinks.meter.addJev(usage.input, estimated);
  sinks.ledger.record({ host, usd, estimated });
}

export function bookAnswer(
  request: PaidRequest,
  answer: { body: string; ok: boolean },
  sinks: Sinks,
): void {
  if (request.host === ANTHROPIC_HOST) {
    const usage = parseAnthropicUsage(answer.body);
    enter(request, usage ?? estimateUsage(request.chars), !usage && answer.ok, sinks);
    return;
  }
  const input = parseJevInputTokens(answer.body);
  enter(request, { ...NO_USAGE, input: input ?? JEV_ESTIMATE_TOKENS }, input === undefined, sinks);
}

export function bookCancelled(request: PaidRequest, arrived: string, sinks: Sinks): void {
  const told = parseAnthropicUsage(arrived) ?? {
    ...NO_USAGE,
    input: estimatePrompt(request.chars),
  };
  const output = Math.max(told.output, estimateTokens(arrivedAnswerChars(arrived)));
  enter(request, { ...told, output }, true, sinks);
}
