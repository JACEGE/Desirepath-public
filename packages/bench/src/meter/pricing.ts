/**
 * Prices in USD per million tokens.
 * Haiku 5.5: https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-12), "Claude Haiku 5.5":
 * prompts up to 100,000 tokens $0.10 in / $0.50 out / $0.125 cache write (5m) / $0.01 cache read;
 * prompts over 100,000 tokens $0.50 / $2.50 / $0.625 / $0.05 (priced per request).
 * Jev: $0.042 per million input tokens, output free (docs/decisions/002-ranker-jev.md).
 */
export type TokenUsage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
};

type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };

const SHORT: Price = { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 };
const LONG: Price = { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 };
const LONG_PROMPT_TOKENS = 100_000;
export const JEV_INPUT_PER_M = 0.042;

export const NO_USAGE: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** Cost of ONE Anthropic request (the long-prompt tier is chosen per request). */
export function anthropicCost(u: TokenUsage): number {
  const prompt = u.input + u.cacheRead + u.cacheWrite;
  const p = prompt > LONG_PROMPT_TOKENS ? LONG : SHORT;
  return (
    (u.input * p.input +
      u.output * p.output +
      u.cacheRead * p.cacheRead +
      u.cacheWrite * p.cacheWrite) /
    1e6
  );
}

export function jevCost(inputTokens: number): number {
  return (inputTokens * JEV_INPUT_PER_M) / 1e6;
}

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
  };
}

const CHARS_PER_TOKEN = 3;
const LARGEST_ESTIMATED_PROMPT = 60_000;
const ASSUMED_ANSWER_TOKENS = 4096;

export const estimateTokens = (chars: number): number => Math.ceil(chars / CHARS_PER_TOKEN);

export const estimatePrompt = (requestChars: number): number =>
  Math.min(LARGEST_ESTIMATED_PROMPT, estimateTokens(requestChars));

export function estimateUsage(requestChars: number): TokenUsage {
  return { ...NO_USAGE, input: estimatePrompt(requestChars), output: ASSUMED_ANSWER_TOKENS };
}
