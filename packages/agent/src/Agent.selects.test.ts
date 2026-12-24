import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { LlmPlanner } from "@desirepath/decision";
import { createFakeLanguageModel, promptText } from "@desirepath/decision/testing";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";
import type { Wanted } from "./testing/scriptedPlan.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

async function open(): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/selects.html`);
  return page;
}
const choose = (target: string, text: string): Wanted => ({ kind: "select", target, text });
const variables = { mail: "me@example.com" };

describe("native selects", () => {
  it("shows the planner what is chosen and offered, bounded and masked", async () => {
    const model = createFakeLanguageModel(() => "stuck | only looking");
    const page = await open();
    await runScripted({
      page,
      plans: [],
      answers: [],
      config: { variables, recovery: { enabled: false } },
      deps: { planner: new LlmPlanner({ model }) },
    });
    const prompt = promptText(model.doGenerateCalls[0]?.prompt ?? []);
    expect(prompt).toContain(
      "#0 Shipping (combobox) | select | chosen: Standard (3-5 days) | options: Standard (3-5 days); Express (1 day) | disabled: Pigeon\n",
    );
    expect(prompt).toContain(
      "chosen: Choose a contact | options: Choose a contact; %mail%; office@shop.example\n",
    );
    expect(prompt).toMatch(/chosen: Floor 1 \| options: Floor 1; .*; Floor 15; 25 more\n/);
    expect(prompt).not.toContain(variables.mail);
  }, 30_000);

  it("takes the only option that contains the words, also one it did not list", async () => {
    const page = await open();
    const { result, planner } = await runScripted({
      page,
      plans: [
        [
          choose("Shipping", "express"),
          { kind: "select", target: "Contact", variable: "mail" },
          choose("Floor", "31"),
        ],
        "done",
      ],
      answers: [],
      config: { variables },
    });
    expect(result).toMatchObject({ success: true, steps: 3 });
    const chosen = "['shipping','contact','floor'].map((id) => document.getElementById(id).value)";
    expect(await page.evaluate(chosen)).toEqual(["exp", "me@example.com", "f31"]);
    const after = planner.requests[1]?.candidates.map((c) => c.options?.chosen?.text);
    expect(after).toEqual(["Express (1 day)", "%mail%", "Floor 31"]);
  }, 30_000);

  it("fails at once and names the options when none fits, in a plan and in a script", async () => {
    const page = await open();
    const wrong = choose("Contact", "sales@shop.example");
    const { result, planner, prompts } = await runScripted({
      page,
      plans: [[wrong], [wrong], "done"],
      answers: [
        `page.getByLabel("Shipping").selectOption("Overnight")`,
        `page.getByLabel("Shipping").selectOption("Express")`,
      ],
      config: { variables },
    });
    expect(result.success).toBe(true);
    const why =
      "has no such option, its options are <page>Choose a contact; %mail%; office@shop.example</page>";
    expect(planner.requests[1]?.history).toMatchObject([
      { name: "Contact", outcome: "failed", why },
    ]);
    // Scripts write a variable as $name.
    expect(prompts[0]).toContain(why.replace("%mail%", "$mail"));
    expect(prompts[1]).toContain("line 1 failed: the element has no such option");
    // Playwright alone would wait 5 s for each of the first two and 3 s for the third.
    expect(result.metrics.durationMs).toBeLessThan(3_000);
  }, 30_000);
});
