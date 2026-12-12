import { NO_USAGE, type TokenUsage } from "./pricing.js";

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const obj = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};

function fromUsage(raw: unknown): TokenUsage {
  const u = obj(raw);
  return {
    input: num(u["input_tokens"]),
    output: num(u["output_tokens"]),
    cacheRead: num(u["cache_read_input_tokens"]),
    cacheWrite: num(u["cache_creation_input_tokens"]),
  };
}

const maxOf = (a: TokenUsage, b: TokenUsage): TokenUsage => ({
  input: Math.max(a.input, b.input),
  output: Math.max(a.output, b.output),
  cacheRead: Math.max(a.cacheRead, b.cacheRead),
  cacheWrite: Math.max(a.cacheWrite, b.cacheWrite),
});

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Token usage of an Anthropic Messages response body: either one JSON object or an SSE stream
 * (`message_start` carries the input side, `message_delta` the cumulative output count).
 * undefined when the body has no usage at all.
 */
export function parseAnthropicUsage(body: string): TokenUsage | undefined {
  const whole = obj(parseJson(body));
  if ("usage" in whole) return fromUsage(whole["usage"]);
  let found = false;
  let total = NO_USAGE;
  for (const line of body.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const event = obj(parseJson(line.slice(5).trim()));
    const raw = event["usage"] ?? obj(event["message"])["usage"];
    if (raw === undefined) continue;
    found = true;
    total = maxOf(total, fromUsage(raw));
  }
  return found ? total : undefined;
}

/** Input tokens Jev (TypeSafe System One) billed for one response; undefined when absent. */
export function parseJevInputTokens(body: string): number | undefined {
  const usage = obj(obj(parseJson(body))["usage"]);
  return typeof usage["input_tokens"] === "number" ? usage["input_tokens"] : undefined;
}
