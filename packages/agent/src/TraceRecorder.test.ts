import { describe, expect, it } from "vitest";
import type { Transition } from "@desirepath/core";
import { silentLogger } from "@desirepath/decision";
import { SqliteGraphStore } from "@desirepath/memory";
import { Privacy } from "./privacy/Privacy.js";
import { TraceRecorder } from "./TraceRecorder.js";

const state = { version: 2, origin: "http://x", hash: "s" } as const;
const target = { role: "button", name: "Start", locator: "b" };
const step = (action: Transition["action"], sideEffect: boolean): Transition => ({
  from: state,
  to: state,
  goal: "start it",
  action,
  sideEffect,
  requires: false,
  cost: { medianDurationMs: 5, successRate: 1 },
  stats: { hits: 1, failures: 0, lastSeen: "2026-01-01" },
  decidedBy: "llm",
});

describe("the path of a recorded step", () => {
  const recorder = () => {
    const raw = new SqliteGraphStore(":memory:");
    return new TraceRecorder({
      store: new Privacy({}, undefined).store(raw),
      logger: silentLogger,
    });
  };

  it("is kept with a step that changed something, not with one that only navigates", async () => {
    const trace = recorder();
    await trace.record(step({ kind: "click", target }, true), "form");
    await trace.record(step({ kind: "click", target }, false), "form");
    await trace.record(step({ kind: "back" }, true), "form");
    expect(trace.transitions.map((t) => "pathHash" in t.action && t.action.pathHash)).toEqual([
      "form",
      false,
      false,
    ]);
  });

  it("is kept, too, when only a wait showed that the step did something", async () => {
    const trace = recorder();
    await trace.record(step({ kind: "click", target }, false), "form");
    await trace.record(step({ kind: "wait", text: "Started" }, true));
    expect(trace.transitions[0]).toMatchObject({ sideEffect: true, action: { pathHash: "form" } });
  });
});
