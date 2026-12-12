import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteGraphStore } from "@desirepath/memory";
import type { Action, Transition } from "@desirepath/core";
import type { Detector } from "@desirepath/vision";
import { Agent } from "./Agent.js";
import type { ConfirmFn } from "./irreversible.js";
import { type Harness, startHarness } from "./testing/harness.js";
import type { FixtureServer } from "./testing/testServer.js";
import {
  allowPayOnly,
  checkoutDeps,
  checkoutDetector,
  openCheckout,
  paid,
  startFrameServer,
} from "./testing/mixedCheckout.js";

let h: Harness;
let frames: FixtureServer;
beforeAll(async () => {
  h = await startHarness();
  frames = await startFrameServer();
});
afterAll(async () => {
  await h.close();
  await frames.close();
});

const config = { variables: { name: "Ada Lovelace", email: "ada@example.com" } };
const GOAL = "fill in name and email and pay";

async function open() {
  const page = await h.newPage();
  await openCheckout(page, h.server.baseUrl, frames);
  return page;
}

/** The detector with the pay box narrowed on its left: a layout whose xy and signature differ. */
function shifted(inner: Detector): Detector {
  return {
    detect: async (png, signal) =>
      (await inner.detect(png, signal)).map((b, i) =>
        i === 0 ? { ...b, x: b.x + 60, w: b.w - 100 } : b,
      ),
  };
}

type Learned = { store: SqliteGraphStore; first: Awaited<ReturnType<Agent["run"]>> };

async function learn(detector: (d: Detector) => Detector = (d) => d): Promise<Learned> {
  const store = new SqliteGraphStore(":memory:");
  const page = await open();
  const { deps } = checkoutDeps(detector(checkoutDetector(page)));
  const first = await new Agent(page, config, {
    ...deps,
    store,
    isDone: paid,
    confirm: allowPayOnly,
  }).run(GOAL);
  expect(first.success).toBe(true);
  return { store, first };
}

function withLabel(edge: Transition, label: string | undefined): Transition {
  const action = edge.action as Extract<Action, { target: unknown }>;
  const { label: _old, ...target } = action.target;
  return { ...edge, action: { ...action, target: label ? { ...target, label } : target } };
}

describe("irreversible visual actions (iframe pay button)", () => {
  it("denies the pay click without a confirm callback and nothing is paid", async () => {
    const page = await open();
    const logs: string[] = [];
    const { deps } = checkoutDeps(checkoutDetector(page));
    const result = await new Agent(
      page,
      { ...config, dbPath: ":memory:" },
      { ...deps, isDone: paid, logger: { warn: (m) => void logs.push(m) } },
    ).run(GOAL);
    expect(result.success).toBe(false);
    expect(await page.evaluate("window.__result")).toBeNull();
    expect(logs.some((l) => l.includes('"pay" denied'))).toBe(true);
  }, 30_000);

  it("denies a visual click the model could not read, even when it is asked", async () => {
    const page = await open();
    const asked: Action[] = [];
    const confirm: ConfirmFn = async (a) => (asked.push(a), false);
    const { deps } = checkoutDeps(checkoutDetector(page), undefined, undefined, null);
    const result = await new Agent(
      page,
      { ...config, dbPath: ":memory:" },
      { ...deps, isDone: paid, confirm },
    ).run(GOAL);
    expect(result.success).toBe(false);
    expect(await page.evaluate("window.__result")).toBeNull();
    expect(asked.length).toBeGreaterThan(0); // every try is asked, none runs
    expect(asked.every((a) => a.kind === "click" && a.target.label === undefined)).toBe(true);
  }, 30_000);

  it("pays with confirm, flags the cross-origin POST, and asks again on replay (0 model calls)", async () => {
    const { store, first } = await learn();
    const edge = first.transitions[2];
    expect(edge?.action).toMatchObject({ target: { label: "pay button" } });
    expect(edge?.sideEffect).toBe(true); // the frame's POST to another origin was seen
    expect(
      store
        .loadGraph()
        .allTransitions()
        .map((t) => t.action),
    ).toContainEqual(
      expect.objectContaining({ target: expect.objectContaining({ label: "pay button" }) }),
    );

    const page = await open();
    const asked: Action[] = [];
    const { deps, vision } = checkoutDeps(checkoutDetector(page));
    const second = await new Agent(page, config, {
      ...deps,
      store,
      isDone: paid,
      confirm: async (a) => (asked.push(a), allowPayOnly(a)),
    }).run(GOAL);
    expect(second).toMatchObject({ success: true, llmCalls: 0 });
    expect(vision.doGenerateCalls).toHaveLength(0);
    expect(asked).toHaveLength(1);
    store.close();
  }, 30_000);

  it("replay without confirm is denied and nothing is paid", async () => {
    const { store } = await learn();
    const page = await open();
    const { deps } = checkoutDeps(checkoutDetector(page));
    const second = await new Agent(page, config, { ...deps, store, isDone: paid }).run(GOAL);
    expect(second.success).toBe(false);
    expect(await page.evaluate("window.__result")).toBeNull();
    store.close();
  }, 30_000);

  it("hands an old unlabeled visual edge to the cascade instead of clicking it", async () => {
    const { store, first } = await learn();
    const old = first.transitions[2];
    if (!old) throw new Error("no pay edge");
    await store.upsertTransition(withLabel(old, undefined));
    expect(JSON.stringify(store.loadGraph().allTransitions())).not.toContain("pay button");

    const page = await open();
    const asked: Action[] = [];
    const { deps, vision } = checkoutDeps(checkoutDetector(page), []);
    const second = await new Agent(page, config, {
      ...deps,
      store,
      isDone: paid,
      confirm: async (a) => (asked.push(a), allowPayOnly(a)),
    }).run(GOAL);
    expect(second.success).toBe(true);
    expect(vision.doGenerateCalls).toHaveLength(1); // the model looked at the live page again
    expect(asked).toHaveLength(1);
    store.close();
  }, 30_000);

  it("hands an irreversible visual edge to the cascade when the layout moved", async () => {
    const { store } = await learn(shifted);
    const page = await open();
    const asked: Action[] = [];
    const { deps, vision } = checkoutDeps(checkoutDetector(page), []);
    const second = await new Agent(page, config, {
      ...deps,
      store,
      isDone: paid,
      confirm: async (a) => (asked.push(a), allowPayOnly(a)),
    }).run(GOAL);
    expect(second.success).toBe(true);
    expect(vision.doGenerateCalls).toHaveLength(1);
    expect(asked).toHaveLength(1);
    store.close();
  }, 30_000);

  it("hands a harmless visual edge to the cascade when the layout moved and no text was read", async () => {
    // Without OCR a lone visual box is no evidence of being the learned control (docs/decisions/009).
    const store = new SqliteGraphStore(":memory:");
    const page1 = await open();
    const { deps } = checkoutDeps(
      shifted(checkoutDetector(page1)),
      undefined,
      undefined,
      "green button",
    );
    const first = await new Agent(page1, config, { ...deps, store, isDone: paid }).run(GOAL);
    expect(first.success).toBe(true);

    const page = await open();
    const asked: Action[] = [];
    const fresh = checkoutDeps(checkoutDetector(page), [], undefined, "green button");
    const second = await new Agent(page, config, {
      ...fresh.deps,
      store,
      isDone: paid,
      confirm: async (a) => (asked.push(a), false),
    }).run(GOAL);
    expect(second.success).toBe(true);
    expect(fresh.vision.doGenerateCalls).toHaveLength(1); // the model looked at the live page
    expect(asked).toHaveLength(0);
    store.close();
  }, 30_000);
});
