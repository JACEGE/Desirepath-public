import { describe, expect, it } from "vitest";
import { JevClient } from "./JevClient.js";
import { JevError } from "./JevError.js";
import { answer, fakeFetch, jsonResponse } from "./fakeFetch.js";

const req = {
  model: "jev-latest",
  state: "s",
  questions: { pick: { type: "choice" as const, instructions: "i", criteria: { a: "x" } } },
};

function client(f: typeof fetch, timeoutMs = 50) {
  return new JevClient({ apiKey: "k", fetch: f, timeoutMs });
}

async function kindOf(p: Promise<unknown>): Promise<JevError> {
  const e = await p.then(
    () => undefined,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(JevError);
  return e as JevError;
}

describe("JevClient", () => {
  it("sends the documented request", async () => {
    const f = fakeFetch(() => jsonResponse(answer({ a: 1 })));
    const res = await client(f.impl).systemOne(req);
    expect(f.calls[0]?.url).toBe("https://api.typesafe.ai/v1/systemone");
    expect(f.calls[0]?.init.method).toBe("POST");
    expect(f.calls[0]?.init.headers).toMatchObject({ authorization: "Bearer k" });
    expect(f.calls[0]?.body).toEqual(req);
    expect(f.calls[0]?.init.signal).toBeInstanceOf(AbortSignal);
    expect(res.answers["pick"]?.probabilities).toEqual({ a: 1 });
  });

  it("maps 400 and 422 to http errors with status", async () => {
    for (const [status, body] of [
      [400, { detail: "bad" }],
      [422, { detail: [{ loc: ["body"], msg: "m", type: "t" }] }],
    ] as const) {
      const f = fakeFetch(() => jsonResponse(body, status));
      const e = await kindOf(client(f.impl).systemOne(req));
      expect(e).toMatchObject({ kind: "http", status });
    }
  });

  it("tolerates non-JSON error bodies", async () => {
    const f = fakeFetch(() => new Response("Unauthorized", { status: 401 }));
    expect(await kindOf(client(f.impl).systemOne(req))).toMatchObject({
      kind: "http",
      status: 401,
    });
  });

  it("rejects malformed responses via Zod", async () => {
    const f = fakeFetch(() => jsonResponse({ model: "m", answers: { pick: { type: "choice" } } }));
    expect(await kindOf(client(f.impl).systemOne(req))).toMatchObject({ kind: "response" });
    const g = fakeFetch(() => new Response("not json", { status: 200 }));
    expect(await kindOf(client(g.impl).systemOne(req))).toMatchObject({ kind: "response" });
  });

  const hanging: typeof fetch = (_i, init) =>
    new Promise((_r, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    });

  it("times out", async () => {
    expect(await kindOf(client(hanging, 20).systemOne(req))).toMatchObject({ kind: "timeout" });
  });

  it("honours caller abort", async () => {
    const ac = new AbortController();
    const p = client(hanging, 5000).systemOne(req, ac.signal);
    ac.abort();
    expect(await kindOf(p)).toMatchObject({ kind: "aborted" });
  });

  it("wraps network failures", async () => {
    const f: typeof fetch = async () => {
      throw new TypeError("down");
    };
    expect(await kindOf(client(f).systemOne(req))).toMatchObject({ kind: "network" });
  });
});
