import { describe, expect, it } from "vitest";
import {
  type Candidate,
  type PlanRequest,
  type PlanStep,
  type StateFingerprint,
  type StepCheckRequest,
  type Transition,
  toGoal,
  transitionKey,
} from "@desirepath/core";
import { LlmTextFiller } from "@desirepath/decision";
import { createFakeLanguageModel } from "@desirepath/decision/testing";
import { SqliteGraphStore } from "@desirepath/memory";
import { throwingDeps } from "../testing/throwingDeps.js";
import { Privacy } from "./Privacy.js";

const variables = { firstName: "Ada", email: "ada@example.com", password: "hunter2" };
const privacy = new Privacy(variables, undefined);
const signal = new AbortController().signal;
const field = (name: string): Candidate => ({
  id: "c1",
  role: "textbox",
  name,
  actions: ["fill"],
  box: { x: 0, y: 0, w: 1, h: 1 },
  source: "dom",
  locator: "f",
});

describe("a planner behind the filter", () => {
  it("is asked ahead in the same way, if it can be", async () => {
    const seen: PlanRequest[] = [];
    const plan = async () => ({
      done: false,
      steps: [{ candidateId: null, kind: "click" as const, target: "%firstName%'s list" }],
      reason: "",
    });
    const ahead = (req: PlanRequest) => {
      seen.push(req);
      return (later: PlanRequest) => {
        seen.push(later);
        return plan();
      };
    };
    const request: PlanRequest = {
      task: "open ADA's list",
      page: { url: "http://x/", title: "Ada", text: "Hi Ada", digest: "d" },
      candidates: [],
      variableNames: Object.keys(variables),
      history: [],
    };
    const { planner } = privacy.deps({ ...throwingDeps(), planner: { plan, ahead } });
    const early = await planner?.ahead?.(request, signal)(request);
    expect(early?.steps).toMatchObject([{ target: "Ada's list" }]);
    expect(seen).toHaveLength(2);
    expect(JSON.stringify(seen)).not.toMatch(/ada\b/i);
    expect(privacy.deps({ ...throwingDeps(), planner: { plan } }).planner?.ahead).toBeUndefined();
  });

  it("sees names of variables, and its steps come back with what the page says", async () => {
    const seen: PlanRequest[] = [];
    const wanted = [
      { candidateId: "c1", kind: "click", target: "%firstName%'s list" },
      { candidateId: null, kind: "fill", target: "Title", text: "For %firstName%" },
      { candidateId: null, kind: "fill", target: "Password", text: "%password%" },
      { candidateId: null, kind: "open", target: "/x?p=%password%" },
    ] as const;
    const { planner } = privacy.deps({
      ...throwingDeps(),
      planner: {
        plan: async (req) => {
          seen.push(req);
          return { done: false, steps: [...wanted], reason: "" };
        },
      },
    });
    const plan = await planner?.plan(
      {
        task: "open ADA's list",
        page: { url: "http://x/?q=ada%40example.com", title: "Ada", text: "Hi Ada", digest: "d" },
        candidates: [{ ...field("Ada's list"), context: "ada@example.com" }],
        variableNames: Object.keys(variables),
        history: [{ kind: "click", role: "link", name: "Ada", outcome: "failed" }],
      },
      signal,
    );
    expect(JSON.stringify(seen)).not.toMatch(/ada\b|ada@|ada%40/i);
    expect(seen[0]?.task).toBe("open %firstName%'s list");
    expect(plan?.steps).toEqual([
      { ...wanted[0], target: "Ada's list" },
      { ...wanted[1], text: "For Ada" },
      { ...wanted[2], text: undefined, variable: "password" },
      // A page must not be able to have a value sent to an address.
      wanted[3],
    ]);
  });
});

describe("a step checker behind the filter", () => {
  it("sees names of variables, and its objections come back with the steps it was asked about", async () => {
    const seen: StepCheckRequest[] = [];
    const { stepChecker } = privacy.deps({
      ...throwingDeps(),
      stepChecker: {
        check: async (req) => {
          seen.push(req);
          return req.steps.slice(1).map((step) => ({ step, concern: "differs" }));
        },
      },
    });
    const steps: PlanStep[] = [
      { candidateId: "c1", kind: "click", target: "Next" },
      { candidateId: "c2", kind: "click", target: "Ada's list" },
    ];
    const found = await stepChecker?.check(
      {
        task: "open ADA's list",
        page: {
          url: "http://x",
          title: "Ada",
          text: "",
          digest: "d",
          unavailable: ["Ada (radio)"],
        },
        candidates: [field("Ada's list")],
        history: [],
        steps,
        next: false,
      },
      signal,
    );
    expect(JSON.stringify(seen)).not.toMatch(/ada\b/i);
    expect(found?.[0]?.step).toBe(steps[1]);
  });
});

describe("a text filler behind the filter", () => {
  it("never gets the values, and does not take a shown value for the name of a field", async () => {
    const model = createFakeLanguageModel(() => ({ variable: "password", value: null }));
    const { textFiller } = privacy.deps({
      ...throwingDeps(),
      textFiller: new LlmTextFiller({ model }),
    });
    const goal = toGoal("log in");
    const filled = await textFiller.resolve(
      { field: field("Secret for ada@example.com"), goal, variables },
      signal,
    );
    expect(filled).toEqual({ value: "hunter2", placeholder: "%password%", usedLlm: true });
    expect(JSON.stringify(model.doGenerateCalls)).not.toMatch(/hunter2|ada@example/);
    const byName = await textFiller.resolve({ field: field("Email"), goal, variables }, signal);
    expect(byName).toEqual({ value: "ada@example.com", placeholder: "%email%", usedLlm: false });
  });
});

describe("the graph behind the filter", () => {
  const state = (hash: string): StateFingerprint => ({ version: 2, origin: "http://x", hash });
  const edge = (action: Transition["action"], to: string): Transition => ({
    from: state("a"),
    to: state(to),
    goal: "open list",
    action,
    sideEffect: false,
    requires: false,
    cost: { medianDurationMs: 5, successRate: 1 },
    stats: { hits: 1, failures: 0, lastSeen: "2026-01-01" },
    decidedBy: "llm",
  });

  it("stores names, gives values back, and finds an edge again under either", async () => {
    const raw = new SqliteGraphStore(":memory:");
    const store = privacy.store(raw);
    const target = { role: "link", name: "Ada's list", locator: `role=link[name="Ada's list"s]` };
    const click = edge({ kind: "click", target }, "b");
    await store.upsertTransition(click);
    const [stored] = raw.loadGraph().allTransitions();
    expect(JSON.stringify(stored)).not.toContain("Ada");
    expect(store.loadGraph().allTransitions()[0]?.action).toEqual(click.action);
    await store.recordOutcome(transitionKey(click), { ok: false, durationMs: 0 });
    expect(raw.loadGraph().allTransitions()[0]?.stats.failures).toBe(1);
    raw.close();
  });

  it("can load what it stored when a caption became longer than the graph accepts", async () => {
    const raw = new SqliteGraphStore(":memory:");
    const visibleText = `${"x".repeat(56)} Ada`;
    const target = { role: "unknown", name: "", locator: "xy=1,1", visibleText };
    await privacy.store(raw).upsertTransition(edge({ kind: "click", target }, "b"));
    expect(privacy.store(raw).loadGraph().allTransitions()).toHaveLength(1);
    expect(JSON.stringify(raw.loadGraph().allTransitions())).not.toContain("Ada");
    raw.close();
  });

  it("leaves the hashes of a place as they are, whatever a value looks like", async () => {
    const raw = new SqliteGraphStore(":memory:");
    const hash = "5ad1c1234e0ada77";
    const target = { role: "button", name: "Add", locator: "b", rowHash: { read: hash } };
    const click = edge({ kind: "click", target, pathHash: hash }, "b");
    const pin = new Privacy({ pin: "1234", firstName: "ada" }, undefined);
    await pin.store(raw).upsertTransition(click);
    expect(raw.loadGraph().allTransitions()[0]?.action).toEqual(click.action);
    expect(pin.store(raw).loadGraph().allTransitions()[0]?.action).toEqual(click.action);
    raw.close();
  });

  it("keeps no address with a value in it", async () => {
    const raw = new SqliteGraphStore(":memory:");
    const store = privacy.store(raw);
    const go = edge({ kind: "goto", url: "http://x/ada%40example.com/lists" }, "b");
    expect(store.canHold(go)).toBe(false);
    await store.upsertTransition(go);
    await store.recordStateUrl({ state: state("a"), url: "http://x/u/Ada" });
    await store.recordStateUrl({ state: state("b"), url: "http://x/help" });
    expect(raw.loadGraph().allTransitions()).toEqual([]);
    expect((await raw.stateUrls()).map((u) => u.url)).toEqual(["http://x/help"]);
    raw.close();
  });
});

describe("without variables", () => {
  it("leaves everything as it is", () => {
    const deps = throwingDeps();
    expect(new Privacy({}, undefined).deps(deps)).toBe(deps);
  });
});
