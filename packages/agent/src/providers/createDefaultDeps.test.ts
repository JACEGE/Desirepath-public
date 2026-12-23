import { describe, expect, it } from "vitest";
import { toGoal, type Candidate } from "@desirepath/core";
import { MissingApiKeyError, createDefaultDeps } from "./createDefaultDeps.js";
import { DEFAULT_MODEL_ID, resolveModelConfig } from "./modelConfig.js";

const SECRET = "sk-test-secret-value";
const candidates: Candidate[] = [
  {
    id: "c1",
    role: "button",
    name: "Sign in",
    actions: ["click"],
    box: { x: 0, y: 0, w: 1, h: 1 },
    source: "dom",
    locator: "x",
  },
];

describe("createDefaultDeps", () => {
  it("requires ANTHROPIC_API_KEY and never echoes key values", () => {
    expect(() => createDefaultDeps({ env: { TYPESAFE_API_KEY: SECRET } })).toThrow(
      MissingApiKeyError,
    );
    try {
      createDefaultDeps({ env: {} });
    } catch (error) {
      expect(String(error)).toContain("ANTHROPIC_API_KEY");
      expect(String(error)).not.toContain(SECRET);
    }
  });

  it("uses only the Anthropic LLM rung without a TypeSafe key", () => {
    const { rungNames, deps } = createDefaultDeps({ env: { ANTHROPIC_API_KEY: SECRET } });
    expect(rungNames).toEqual(["llm", "vision"]);
    expect(deps.rungs.map((r) => r.name)).toEqual(["llm", "vision"]);
  });

  it("wires the plan phase, with and without a TypeSafe key", () => {
    for (const env of [{}, { TYPESAFE_API_KEY: SECRET }]) {
      const { deps } = createDefaultDeps({ env: { ANTHROPIC_API_KEY: SECRET, ...env } });
      expect(deps.planner).toBeDefined();
      expect(deps.grounder).toBeDefined();
    }
  });

  it("puts the Jev ranker before the LLM and counts its calls", async () => {
    const body = {
      model: "jev-latest",
      answers: {
        pick: { type: "choice", choice: "c1", confidence: 0.9, probabilities: { c1: 0.95 } },
      },
      usage: { input_tokens: 1, output_tokens: 1 },
    };
    const fetchFake: typeof fetch = async () =>
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    const { rungNames, deps, usage } = createDefaultDeps({
      env: { ANTHROPIC_API_KEY: SECRET, TYPESAFE_API_KEY: SECRET },
      fetch: fetchFake,
    });
    expect(rungNames).toEqual(["ranker", "llm", "vision"]);
    const ranker = deps.rungs[0]?.model;
    const signal = new AbortController().signal;
    const req = {
      goal: toGoal("sign in"),
      state: { version: 1 as const, origin: "o", hash: "h" },
      candidates,
    };
    expect(await ranker?.decide(req, signal)).toMatchObject({ kind: "choice", candidateId: "c1" });
    expect(usage.jevCalls).toBe(1);
  });
});

describe("recovery escalation", () => {
  it("has no recovery rungs unless DESIREPATH_MODEL_RECOVERY is set", () => {
    const base = createDefaultDeps({ env: { ANTHROPIC_API_KEY: SECRET, DESIREPATH_MODEL: "m" } });
    expect(base.deps.recoveryRungs).toBeUndefined();
    const env = { ANTHROPIC_API_KEY: SECRET, DESIREPATH_MODEL_RECOVERY: "big" };
    const { deps } = createDefaultDeps({ env });
    expect(deps.recoveryRungs?.map((r) => r.name)).toEqual(["llm", "vision"]);
    expect(deps.recoveryRungs?.[0]?.model).not.toBe(deps.rungs[0]?.model);
    expect(resolveModelConfig(env).recovery).toBe("big");
    expect(resolveModelConfig({ DESIREPATH_MODEL: "all" }).recovery).toBeUndefined();
  });
});

describe("resolveModelConfig", () => {
  it("defaults to Haiku and lets env and input override per role", () => {
    expect(resolveModelConfig({})).toEqual({
      decision: DEFAULT_MODEL_ID,
      textFill: DEFAULT_MODEL_ID,
      goalJudge: DEFAULT_MODEL_ID,
      vision: DEFAULT_MODEL_ID,
    });
    expect(
      resolveModelConfig(
        {
          DESIREPATH_MODEL: "m-all",
          DESIREPATH_MODEL_GOAL_JUDGE: "m-judge",
          DESIREPATH_MODEL_VISION: "m-vision",
        },
        { decision: "m-in" },
      ),
    ).toEqual({ decision: "m-in", textFill: "m-all", goalJudge: "m-judge", vision: "m-vision" });
  });
});
