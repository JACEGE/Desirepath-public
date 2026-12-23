import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { type Turn, nameGrounder, scriptedPlanner } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const deps = (...turns: Turn[]) => ({
  ...throwingDeps(),
  planner: scriptedPlanner(turns),
  grounder: nameGrounder(),
});

/** "Add" appears only `delayMs` after "Open" was clicked, long after the page went quiet. */
async function slowPage(delayMs: number) {
  const page = await h.newPage();
  await page.setContent(`<button id="open">Open</button><main></main><script>
    document.getElementById("open").onclick = () => {
      document.querySelector("main").innerHTML = "<p>Your list</p>";
      setTimeout(() => {
        document.querySelector("main").innerHTML =
          "<button onclick='this.textContent=\\"Added\\"'>Add</button>";
      }, ${delayMs});
    };</script>`);
  return page;
}

describe("patience of the plan phase", () => {
  it("looks again for a late element instead of planning again", async () => {
    const page = await slowPage(400);
    const d = deps(
      [
        { kind: "click", target: "Open" },
        { kind: "click", target: "Add" },
      ],
      "done",
    );
    const result = await new Agent(page, { dbPath: ":memory:" }, d).run("add it");
    // The third call is the plan asked for meanwhile and dropped once the element showed up.
    expect(result).toMatchObject({ success: true, steps: 2, llmCalls: 3 });
    expect(await page.textContent("main")).toBe("Added");
  });

  it("asks for a careful plan after an empty one, then goes back to fast plans", async () => {
    const page = await slowPage(0);
    const d = deps([], [{ kind: "click", target: "Open" }], "done");
    const result = await new Agent(page, { dbPath: ":memory:" }, d).run("open it");
    expect(result).toMatchObject({ success: true, steps: 1, llmCalls: 3 });
    expect(d.planner.requests.map((r) => r.careful)).toEqual([false, true, false]);
  });
});
