import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomPerceiver } from "@desirepath/perception";
import { Executor } from "./Executor.js";
import { type Harness, startHarness } from "./testing/harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const signal = new AbortController().signal;

describe("styled checkboxes and radios", () => {
  it("are candidates with status and row text, and can be clicked", async () => {
    const page = await h.newPage();
    await page.goto(`${h.server.baseUrl}/styled-controls.html`);
    const toggles = await new DomPerceiver().perceive(page, signal);
    expect(toggles.map((c) => [c.role, c.name, c.context, c.status?.checked])).toEqual([
      ["checkbox", "", "buy milk", false],
      ["checkbox", "", "walk the dog", false],
      ["checkbox", "Newsletter", undefined, false],
      ["radio", "Large", undefined, false],
    ]);
    expect(toggles.every((c) => c.box.w >= 30)).toBe(true);
    const executor = new Executor(page);
    for (const c of toggles.slice(1)) {
      const step = { kind: "click", locator: c.locator, elementId: c.id } as const;
      expect(await executor.execute(step, { signal, timeoutMs: 3000 })).toMatchObject({ ok: true });
    }
    const after = await new DomPerceiver().perceive(page, signal);
    expect(after.map((c) => c.status?.checked)).toEqual([false, true, true, true]);
  });
});
