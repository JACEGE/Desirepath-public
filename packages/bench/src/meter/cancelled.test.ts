import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CostLedger } from "./CostLedger.js";
import { installMeteredFetch } from "./installFetch.js";
import { UsageMeter } from "./UsageMeter.js";

const ANTHROPIC = "https://api.anthropic.com/v1/messages";
const JEV = "https://api.typesafe.ai/v1/systemone";
const BODY = JSON.stringify({ prompt: "x".repeat(300) });
const PROMPT_ESTIMATE = Math.ceil(BODY.length / 3);

const event = (data: unknown): string => `event: e\ndata: ${JSON.stringify(data)}\n\n`;
const STARTED = event({
  type: "message_start",
  message: {
    usage: {
      input_tokens: 1200,
      cache_read_input_tokens: 300,
      cache_creation_input_tokens: 100,
      output_tokens: 2,
    },
  },
});
const TEXT = event({
  type: "content_block_delta",
  delta: { type: "text_delta", text: "a".repeat(30) },
});
const INPUT = event({
  type: "content_block_delta",
  delta: { type: "input_json_delta", partial_json: "b".repeat(15) },
});
const ENDED = event({ type: "message_delta", usage: { output_tokens: 7 } });

let server: Server;
let arrived: () => void;
let answer: string[] | "none";
let meter: UsageMeter;
let hook: ReturnType<typeof installMeteredFetch>;
let ledgerFile: string;

beforeEach(async () => {
  answer = "none";
  server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      if (answer !== "none") {
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (const part of answer) res.write(part);
        if (answer.includes(ENDED)) res.end();
      }
      arrived();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const network = globalThis.fetch;
  const { port } = server.address() as AddressInfo;
  vi.stubGlobal("fetch", (_url: unknown, init: RequestInit) =>
    network(`http://127.0.0.1:${port}/`, init),
  );
  meter = new UsageMeter();
  ledgerFile = join(mkdtempSync(join(tmpdir(), "bench-cancel-")), "ledger.jsonl");
  hook = installMeteredFetch({ meter, ledger: new CostLedger(ledgerFile, 5) });
  meter.begin();
});

afterEach(async () => {
  hook.restore();
  vi.unstubAllGlobals();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const booked = (): unknown[] =>
  readFileSync(ledgerFile, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as unknown);

function send(url: string) {
  const reached = new Promise<void>((resolve) => {
    arrived = resolve;
  });
  const abort = new AbortController();
  const response = fetch(url, { method: "POST", body: BODY, signal: abort.signal });
  return { reached, abort, response };
}

async function readUntil(response: Response, text: string): Promise<void> {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let seen = "";
  while (!seen.includes(text)) {
    const part = await reader?.read();
    if (!part || part.done) throw new Error(`ended before ${text}`);
    seen += decoder.decode(part.value, { stream: true });
  }
}

describe("cancelled requests", () => {
  it("book a cut stream with the input it told and the output that had arrived", async () => {
    answer = [STARTED, TEXT, INPUT];
    const { abort, response } = send(ANTHROPIC);
    await readUntil(await response, INPUT);
    abort.abort();
    await hook.settle();
    expect(meter.end()).toMatchObject({
      llmCalls: 1,
      input: 1200,
      cacheRead: 300,
      cacheWrite: 100,
      output: 15,
      estimatedCalls: 1,
    });
    const usd = (1200 * 0.1 + 300 * 0.01 + 100 * 0.125 + 15 * 0.5) / 1e6;
    expect(meter.end().costUsd).toBeCloseTo(usd, 12);
    expect(booked()).toMatchObject([{ host: "api.anthropic.com", estimated: true }]);
  });

  it("book a request cancelled before any answer with its estimated input and no output", async () => {
    const { reached, abort, response } = send(ANTHROPIC);
    await reached;
    abort.abort();
    await expect(response).rejects.toThrow("aborted");
    expect(meter.end()).toMatchObject({
      llmCalls: 1,
      input: PROMPT_ESTIMATE,
      output: 0,
      estimatedCalls: 1,
    });
    expect(booked()).toMatchObject([
      { host: "api.anthropic.com", usd: (PROMPT_ESTIMATE * 0.1) / 1e6, estimated: true },
    ]);
  });

  it("book a cancelled Jev request the same way, at Jev's price", async () => {
    const { reached, abort, response } = send(JEV);
    await reached;
    abort.abort();
    await expect(response).rejects.toThrow("aborted");
    expect(meter.end()).toMatchObject({
      jevCalls: 1,
      jevInputTokens: PROMPT_ESTIMATE,
      estimatedCalls: 1,
      costUsd: (PROMPT_ESTIMATE * 0.042) / 1e6,
    });
    expect(booked()).toMatchObject([{ host: "api.typesafe.ai", estimated: true }]);
  });

  it("do not count when nothing was sent", async () => {
    await expect(
      fetch(ANTHROPIC, { method: "POST", body: BODY, signal: AbortSignal.abort() }),
    ).rejects.toThrow("aborted");
    expect(meter.end()).toMatchObject({ llmCalls: 0, costUsd: 0 });
  });

  it("leave a finished stream alone: its own numbers, nothing estimated", async () => {
    answer = [STARTED, TEXT, ENDED];
    const { response } = send(ANTHROPIC);
    await (await response).text();
    await hook.settle();
    expect(meter.end()).toMatchObject({ llmCalls: 1, input: 1200, output: 7, estimatedCalls: 0 });
  });
});
