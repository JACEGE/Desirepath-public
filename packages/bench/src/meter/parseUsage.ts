import type { TokenUsage } from "./pricing.js";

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

const streamEvents = (body: string): Record<string, unknown>[] =>
  body
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => obj(parseJson(line.slice(5).trim())));

export function parseAnthropicUsage(body: string): TokenUsage | undefined {
  const whole = obj(parseJson(body));
  if ("usage" in whole) return fromUsage(whole["usage"]);
  const told = streamEvents(body)
    .map((event) => event["usage"] ?? obj(event["message"])["usage"])
    .filter((usage) => usage !== undefined);
  return told.length > 0 ? told.map(fromUsage).reduce(maxOf) : undefined;
}

export function arrivedAnswerChars(body: string): number {
  return streamEvents(body)
    .map((event) => obj(event["delta"]))
    .flatMap((delta) => [delta["text"], delta["partial_json"], delta["thinking"]])
    .reduce<number>((sum, part) => sum + (typeof part === "string" ? part.length : 0), 0);
}

/** Input tokens Jev (TypeSafe System One) billed for one response; undefined when absent. */
export function parseJevInputTokens(body: string): number | undefined {
  const usage = obj(obj(parseJson(body))["usage"]);
  return typeof usage["input_tokens"] === "number" ? usage["input_tokens"] : undefined;
}
