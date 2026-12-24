import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BudgetExceededError } from "./BudgetExceededError.js";
import { CostLedger } from "./CostLedger.js";
import { parseAnthropicUsage, parseJevInputTokens } from "./parseUsage.js";
import { anthropicCost, estimateUsage, jevCost } from "./pricing.js";
import { UsageMeter } from "./UsageMeter.js";

const tmp = (): string => join(mkdtempSync(join(tmpdir(), "bench-ledger-")), "ledger.jsonl");

describe("pricing", () => {
  it("prices a short prompt at $0.10 in / $0.50 out per MTok", () => {
    const usd = anthropicCost({ input: 100_000, output: 100_000, cacheRead: 0, cacheWrite: 0 });
    expect(usd).toBeCloseTo(0.06, 10);
  });
  it("prices cache reads and writes", () => {
    const usd = anthropicCost({ input: 0, output: 0, cacheRead: 50_000, cacheWrite: 50_000 });
    expect(usd).toBeCloseTo(0.00675, 10);
  });
  it("switches to the long-prompt tier above 100k prompt tokens (cache counts)", () => {
    const usd = anthropicCost({ input: 50_000, output: 0, cacheRead: 60_000, cacheWrite: 0 });
    expect(usd).toBeCloseTo((50_000 * 0.5 + 60_000 * 0.05) / 1e6, 10);
  });
  it("Jev costs $0.042 per million input tokens", () => {
    expect(jevCost(1_000_000)).toBeCloseTo(0.042, 10);
  });
  it("estimates conservatively and caps the prompt", () => {
    expect(estimateUsage(300)).toMatchObject({ input: 100, output: 4096 });
    expect(estimateUsage(10_000_000).input).toBe(60_000);
  });
});

describe("parseAnthropicUsage", () => {
  it("reads a JSON response", () => {
    const body = JSON.stringify({
      usage: {
        input_tokens: 10,
        output_tokens: 3,
        cache_read_input_tokens: 5,
        cache_creation_input_tokens: 2,
      },
    });
    expect(parseAnthropicUsage(body)).toEqual({
      input: 10,
      output: 3,
      cacheRead: 5,
      cacheWrite: 2,
    });
  });
  it("reads an SSE stream: input from message_start, cumulative output from message_delta", () => {
    const body = [
      'data: {"type":"message_start","message":{"usage":{"input_tokens":100,"output_tokens":1}}}',
      'data: {"type":"content_block_delta"}',
      'data: {"type":"message_delta","usage":{"output_tokens":7}}',
      'data: {"type":"message_delta","usage":{"output_tokens":42}}',
    ].join("\n");
    expect(parseAnthropicUsage(body)).toMatchObject({ input: 100, output: 42 });
  });
  it("returns undefined without usage", () => {
    expect(parseAnthropicUsage('{"error":"x"}')).toBeUndefined();
    expect(parseAnthropicUsage("not json")).toBeUndefined();
  });
  it("reads Jev input tokens", () => {
    expect(parseJevInputTokens('{"usage":{"input_tokens":321,"output_tokens":1}}')).toBe(321);
    expect(parseJevInputTokens("{}")).toBeUndefined();
  });
});

describe("UsageMeter", () => {
  it("sums calls and cost per run and resets on begin", () => {
    const m = new UsageMeter();
    m.begin();
    m.addAnthropic({ input: 1000, output: 100, cacheRead: 0, cacheWrite: 0 }, false);
    m.addAnthropic({ input: 1000, output: 100, cacheRead: 0, cacheWrite: 0 }, true);
    m.addJev(1000, false);
    const u = m.end();
    expect(u).toMatchObject({
      llmCalls: 2,
      jevCalls: 1,
      input: 2000,
      output: 200,
      estimatedCalls: 1,
    });
    expect(u.costUsd).toBeCloseTo((2 * (1000 * 0.1 + 100 * 0.5)) / 1e6 + (1000 * 0.042) / 1e6, 12);
    m.begin();
    expect(m.end().llmCalls).toBe(0);
  });
});

describe("CostLedger", () => {
  it("persists entries and resumes the total from disk", () => {
    const path = tmp();
    const a = new CostLedger(path, 5);
    a.record({ host: "api.anthropic.com", usd: 1.25, estimated: false });
    a.record({ host: "api.typesafe.ai", usd: 0.5, estimated: true });
    expect(readFileSync(path, "utf8").trim().split("\n")).toHaveLength(2);
    const b = new CostLedger(path, 5);
    expect(b.totalUsd).toBeCloseTo(1.75, 10);
    expect(b.remainingUsd).toBeCloseTo(3.25, 10);
  });
  it("refuses a reserve that would pass the cap, and allows one that fits exactly", () => {
    const l = new CostLedger(tmp(), 5);
    l.record({ host: "h", usd: 4.9, estimated: false });
    expect(() => l.assertRoom(0.1)).not.toThrow();
    expect(() => l.assertRoom(0.11)).toThrow(BudgetExceededError);
  });
});
