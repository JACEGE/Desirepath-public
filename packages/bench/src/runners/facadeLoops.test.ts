import type { Page } from "playwright";
import { describe, expect, it, vi } from "vitest";
import { nestedWorkspace } from "../tasks/nestedWorkspace.js";
import { FACADE_LOOPS, goalPrompt } from "./facadeLoops.js";
import type { FacadeTools } from "./stagehandFacade.js";

const task = { ...nestedWorkspace, goal: "log in", variables: { password: "pw1" } };
const context = { task, page: { url: () => "http://x/" } as Page };
const click = [{ op: "click", id: "0-7" }];

function facadeOn(states: string[]) {
  const facade = {
    run: vi.fn(async (): Promise<unknown> => ({ title: "T" })),
    runActions: vi.fn(async (): Promise<unknown> => ({ completed: 1 })),
    snapshot: vi.fn(async () => states.shift() ?? "no page left"),
    screenshot: vi.fn(async () => ({ data: "d", mimeType: "image/png" })),
  };
  return facade satisfies FacadeTools;
}

describe("goalPrompt", () => {
  it("keeps the goal text and adds start url and values", () => {
    const prompt = goalPrompt("log in", "http://x/", { password: "pw1" });
    expect(prompt.startsWith("log in\n\n")).toBe(true);
    expect(prompt).toContain("on this url: http://x/");
    expect(prompt).toContain("- password: pw1");
    expect(goalPrompt("log in", "http://x/", {})).not.toContain("Values");
  });
});

describe("the published loop", () => {
  it("gets the goal alone, the facade as it is and no caching", async () => {
    const facade = facadeOn(["[0-1] start"]);
    const loop = await FACADE_LOOPS.published(context, facade);
    expect(loop).toEqual({
      facade,
      prompt: goalPrompt("log in", "http://x/", task.variables),
      cached: false,
    });
    expect(facade.snapshot).not.toHaveBeenCalled();
  });
});

describe("the tuned loop", () => {
  it("adds the first snapshot to the same prompt and turns caching on", async () => {
    const { prompt, cached } = await FACADE_LOOPS.tuned(context, facadeOn(["[0-1] start"]));
    expect(prompt.startsWith(goalPrompt("log in", "http://x/", task.variables))).toBe(true);
    expect(prompt).toContain("already open");
    expect(prompt.endsWith("Page now:\n[0-1] start")).toBe(true);
    expect(cached).toBe(true);
  });

  it("answers code and actions with their result and the page after them", async () => {
    const inner = facadeOn(["[0-1] start", "[0-2] after code", "[0-3] after actions"]);
    const { facade } = await FACADE_LOOPS.tuned(context, inner);
    expect(await facade.run("return 1")).toBe(
      '{\n  "title": "T"\n}\n\nPage now:\n[0-2] after code',
    );
    expect(await facade.runActions(click)).toContain("Page now:\n[0-3] after actions");
    expect(inner.run).toHaveBeenCalledWith("return 1");
    expect(inner.runActions).toHaveBeenCalledWith(click);
  });

  it("shows the page after a failed run too, and the failure stays one", async () => {
    const inner = facadeOn(["[0-1] start", "[0-2] still there"]);
    inner.run.mockRejectedValueOnce(new Error("no element matched"));
    const { facade } = await FACADE_LOOPS.tuned(context, inner);
    await expect(facade.run("x")).rejects.toThrow(
      "no element matched\n\nPage now:\n[0-2] still there",
    );
  });

  it("keeps the result of a run when the page cannot be read after it", async () => {
    const inner = facadeOn(["[0-1] start"]);
    const { facade } = await FACADE_LOOPS.tuned(context, inner);
    inner.snapshot.mockRejectedValueOnce(new Error("page is closed"));
    expect(await facade.run("x")).toContain('"title": "T"\n}\n\nPage now:\npage is closed');
  });

  it("leaves snapshot and screenshot as they are", async () => {
    const inner = facadeOn(["[0-1] start", "[0-2] asked"]);
    const { facade } = await FACADE_LOOPS.tuned(context, inner);
    expect(await facade.snapshot({ includeIframes: false })).toBe("[0-2] asked");
    expect(inner.snapshot).toHaveBeenLastCalledWith({ includeIframes: false });
    expect(await facade.screenshot({ type: "png" })).toEqual({ data: "d", mimeType: "image/png" });
  });
});
