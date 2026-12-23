import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { toGoal } from "@desirepath/core";
import { promptText } from "@desirepath/decision/testing";
import { DomPerceiver } from "@desirepath/perception";
import { fingerprintState, SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, scriptedDeps, startHarness } from "./testing/harness.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

async function open(path: string): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/${path}`);
  return page;
}
const signal = new AbortController().signal;
const perceive = (page: Page) => new DomPerceiver().perceive(page, signal);

describe("below the fold", () => {
  it("clicks a link 1800 px down, and replays it with 0 model calls", async () => {
    const store = new SqliteGraphStore(":memory:");
    const page = await open("long-page.html");
    const learn = scriptedDeps([{ role: "link", name: "Form Authentication" }], "Login");
    const first = await new Agent(page, {}, { ...learn, store }).run(
      "open the form authentication page",
    );
    expect(first).toMatchObject({ success: true, steps: 1, reason: "goal reached" });
    expect(await page.getByRole("button", { name: "Login" }).isVisible()).toBe(true);

    const fake = throwingDeps();
    const again = await open("long-page.html");
    const second = await new Agent(again, {}, { ...fake, store }).run(
      "open the form authentication page",
    );
    expect(second).toMatchObject({ success: true, llmCalls: 0 });
    expect(second.transitions.map((t) => t.decidedBy)).toEqual(["graph"]);
    expect(await again.getByRole("button", { name: "Login" }).isVisible()).toBe(true);
    expect(fake.calls()).toBe(0);
  });

  it("gives the same state fingerprint at any scroll position", async () => {
    const page = await open("long-page.html");
    const url = page.url();
    const at = async (y: number) => {
      await page.evaluate(`window.scrollTo(0, ${y})`);
      return fingerprintState(url, await perceive(page));
    };
    const top = await at(0);
    expect(await at(900)).toEqual(top);
    expect(await at(5000)).toEqual(top);
  });

  it("blocks a candidate that turns out covered once scrolled in, instead of clicking it", async () => {
    const page = await open("long-page.html");
    // Perception sees nothing wrong; a full-screen layer appears as soon as the page scrolls.
    await page.evaluate(`(() => {
      const native = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (...args) {
        native.apply(this, args);
        document.body.insertAdjacentHTML("beforeend",
          '<div style="position:fixed;inset:0;background:#ccc"></div>');
      };
    })()`);
    const logs: string[] = [];
    const deps = scriptedDeps([{ role: "link", name: "Form Authentication" }], "Login");
    const agent = new Agent(page, {}, { ...deps, logger: { warn: (m) => logs.push(m) } });
    const result = await agent.run("open the form authentication page");
    expect(result.success).toBe(false);
    expect(result.steps).toBe(0);
    expect(logs.some((l) => l.includes("action failed"))).toBe(true);
    expect(await page.getByRole("button", { name: "Login" }).count()).toBe(0);
  });
});

describe("long lists and scroll containers", () => {
  it("finds Article 250 among 300 links; the model sees 100 and is told 200 were left out", async () => {
    const page = await open("list-300.html");
    const deps = scriptedDeps([{ match: /"Article 250"/ }], "Back to list");
    const result = await new Agent(page, {}, deps).run("open article 250");
    expect(result).toMatchObject({ success: true, steps: 1 });
    expect(await page.locator("#title").textContent()).toBe("Article 250");
    const first = promptText(deps.llm.doGenerateCalls[0]?.prompt ?? []);
    expect(first).toContain("201 more interactive elements on the page are not listed");
    expect(first.match(/^- c[\d-]+ \|/gm)).toHaveLength(100);
  });

  it("clicks a row that is only visible after scrolling the container", async () => {
    const page = await open("nested-scroll.html");
    const cands = await perceive(page);
    expect(cands.some((c) => c.name === "Collapsed entry")).toBe(false);
    const deps = scriptedDeps([{ role: "button", name: "Row 35" }], "never");
    const result = await new Agent(page, {}, deps).run("open row 35");
    expect(result.steps).toBe(1);
    expect(await page.evaluate("window.__opened")).toBe(35);
    expect(await page.evaluate("window.scrollY")).toBe(0);
  });
});

describe("a modal over a long page", () => {
  it("offers nothing behind the dialog, then the whole page once it is closed", async () => {
    const page = await open("modal-long.html");
    expect((await perceive(page)).map((c) => c.name)).toEqual(["Accept"]);
    const script = [
      { role: "link", name: "Far link" },
      { role: "button", name: "Accept" },
      { role: "link", name: "Far link" },
    ];
    const result = await new Agent(page, {}, scriptedDeps(script, "never")).run(
      "click the far link",
    );
    // First pick is not on the page (null), so the run ends without a click behind the dialog.
    expect(result.steps).toBe(0);
    expect(await page.title()).not.toBe("far clicked");
    await page.getByRole("button", { name: "Accept" }).click();
    expect((await perceive(page)).map((c) => c.name)).toEqual(["Top link", "Far link"]);
  });

  it("closes the dialog first and then clicks the far link", async () => {
    const page = await open("modal-long.html");
    const script = [
      { role: "button", name: "Accept" },
      { role: "link", name: "Far link" },
    ];
    const deps = {
      ...scriptedDeps(script, "never"),
      isDone: async (p: Page) => (await p.title()) === "far clicked",
    };
    const result = await new Agent(page, {}, deps).run("click the far link");
    expect(result).toMatchObject({ success: true, steps: 2 });
  });
});

describe("script-only clickables", () => {
  it("sorts a table through a header that only has a click listener", async () => {
    const page = await open("sortable.html");
    const cands = await perceive(page);
    expect(cands.map((c) => [c.role, c.name])).toEqual([
      ["generic", "Last Name"],
      ["generic", "First Name"],
      ["generic", "Due"],
    ]);
    const firstCell = () => page.locator("tbody tr:first-child td:first-child").textContent();
    expect(await firstCell()).toBe("Smith");
    const deps = {
      ...scriptedDeps([{ role: "generic", name: "Last Name" }], "never"),
      isDone: async () => (await firstCell()) === "Bach",
    };
    const result = await new Agent(page, {}, deps).run(toGoal("sort by last name"));
    expect(result).toMatchObject({ success: true, steps: 1 });
  });
});
