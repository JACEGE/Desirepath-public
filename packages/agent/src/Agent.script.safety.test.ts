import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { SqliteGraphStore } from "@desirepath/memory";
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
  await page.goto(`${h.server.baseUrl}/widgets.html`);
  return page;
}

const done = (page: Page) => page.evaluate("window.__done");
const STEP: Wanted = { kind: "click", target: "Nowhere" };
const stuckPlans = [[STEP], [STEP], "done"] as const;

describe("the irreversible gate inside a script", () => {
  for (const [how, script] of [
    ["by name", `page.getByRole("button", { name: "Buy now" }).click()`],
    ["by an inner element", `page.locator("form span").click()`],
    ["by a box around it", `page.locator("#box").click()`],
    ["by Enter on the button", `page.getByRole("button", { name: "Buy now" }).press("Enter")`],
    ["by Enter in a field of its form", `page.getByLabel("Voucher").press("Enter")`],
  ] as const) {
    it(`stops a purchase ${how}`, async () => {
      const page = await open();
      const { result, prompts } = await runScripted({ page, plans: stuckPlans, answers: [script] });
      expect(await done(page)).toEqual([]);
      expect(result).toMatchObject({ success: false, steps: 0, recoveries: 0 });
      expect(result.reason).toContain("irreversible action denied");
      expect(prompts).toHaveLength(1);
    }, 30_000);
  }

  it("asks once and buys when the user allows it", async () => {
    const page = await open();
    const asked: string[] = [];
    const confirm = async (action: object) => {
      asked.push(JSON.stringify(action));
      return true;
    };
    await runScripted({
      page,
      plans: stuckPlans,
      answers: [`page.locator("form span").click()`],
      deps: { confirm },
    });
    expect(await done(page)).toEqual(["paid"]);
    expect(asked).toHaveLength(1);
  }, 30_000);

  it("does not let a line break in a value press Enter, nor a click land on a canvas", async () => {
    const page = await open();
    const { prompts } = await runScripted({
      page,
      plans: stuckPlans,
      config: { variables: { code: "abcd\n" } },
      answers: [
        `page.getByLabel("Voucher").pressSequentially($code)`,
        `page.locator("canvas").click()`,
        "stuck | nothing",
      ],
    });
    expect(await done(page)).toEqual([]);
    expect(prompts[1]).toContain("cannot type line breaks");
    expect(prompts[2]).toContain("a canvas or a closed component");
  }, 30_000);
});

describe("a control only pixels show", () => {
  for (const pointer of ["pay-button", "main", "body"]) {
    it(`is out of a script's reach through ${pointer}`, async () => {
      const page = await h.newPage();
      // Its caption is in a closed shadow root, right in the middle of everything around it.
      await page.setContent(`<body style="margin:0"><main style="height:60px">Secure payment
        <pay-button style="position:fixed;inset:0"></pay-button></main><button style="position:relative;z-index:1">Help</button>
        <script>
          window.__done = [];
          const root = document.querySelector("pay-button").attachShadow({ mode: "closed" });
          root.innerHTML = "<button style='width:100%;height:100%'>Buy now</button>";
          root.firstChild.onclick = () => window.__done.push("paid");
        </script></body>`);
      const { prompts } = await runScripted({
        page,
        plans: stuckPlans,
        answers: [`page.locator("${pointer}").click()`, "stuck | no"],
      });
      expect(await done(page)).toEqual([]);
      expect(prompts[1]).toContain("line 1 failed");
    }, 30_000);
  }
});

describe("a script's text", () => {
  it("is refused as a whole when one line is not in the language", async () => {
    const page = await open();
    const { prompts, result } = await runScripted({
      page,
      plans: stuckPlans,
      answers: [
        `page.getByText("Pick a country").click()\npage.evaluate("note('evil')")`,
        `page.getByRole("checkbox").check()`,
      ],
    });
    expect(await done(page)).toEqual([]);
    expect(prompts[1]).toContain("Nothing ran. line 2: .evaluate()");
    expect(await page.locator(".country.open").count()).toBe(0);
    expect(result).toMatchObject({ success: true, steps: 1 });
  }, 30_000);
});

describe("a variable's value in a script", () => {
  it("never reaches a model request, a log or the graph", async () => {
    const page = await open();
    const store = new SqliteGraphStore(":memory:");
    const secrets = { email: "Ada.Love@example.com", password: "hunter2secret" };
    const { result, prompts, logs, planner } = await runScripted({
      page,
      plans: stuckPlans,
      config: { variables: secrets },
      deps: { store },
      answers: [
        `page.getByLabel("Email").fill($email)
page.getByLabel("Password").fill($password)
page.locator("#echo").innerText()
page.getByLabel("Email").inputValue()
page.getByLabel("Password").inputValue()
page.getByText($email).click()
page.ariaSnapshot()`,
        `page.getByLabel("Email").selectOption($email)`,
        "stuck | seen enough",
      ],
    });
    expect(await page.locator("#email").inputValue()).toBe(secrets.email);
    expect(prompts[1]).toContain("line 3 ok: Hello $email");
    expect(prompts[1]).toContain('line 4 ok: "$email"');
    expect(prompts[1]).toContain("a password is not shown");
    expect(prompts[2]).toContain("line 1 failed: the element is not a native select");
    const graph = JSON.stringify(store.loadGraph().allTransitions());
    expect(graph).toContain("%email%");
    // The page shows the address in capitals, too.
    const seen = JSON.stringify([prompts, logs, result, graph]).toLowerCase();
    expect(seen).not.toContain("ada.love");
    expect(seen).not.toContain("hunter2");
    expect(JSON.stringify(planner.requests)).not.toContain(secrets.email);
    store.close();
  }, 30_000);
});

describe("the limits of a run", () => {
  it("counts every acting line as a step", async () => {
    const page = await open();
    const { result } = await runScripted({
      page,
      plans: [[STEP]],
      config: { maxSteps: 2 },
      answers: [
        `page.getByLabel("City").fill("a")
page.getByLabel("Voucher").fill("b")
page.getByLabel("Email").fill("c")`,
      ],
    });
    expect(result).toMatchObject({ success: false, steps: 2, reason: "max steps reached" });
    expect(await page.locator("#email").inputValue()).toBe("");
  }, 30_000);

  it("writes six scripts per run at most, however often it gets stuck", async () => {
    const page = await open();
    const { prompts } = await runScripted({
      page,
      plans: [[STEP]],
      // Always progress, never the step that was asked for.
      answers: ["a", "b", "c", "d", "e", "f", "g"].map(
        (text) => `page.getByLabel("Email").fill("${text}")`,
      ),
    });
    expect(prompts).toHaveLength(6);
  }, 60_000);

  it("ends with the run's time limit", async () => {
    const page = await open();
    const started = performance.now();
    const { result } = await runScripted({
      page,
      plans: [[STEP]],
      config: { timeouts: { runMs: 4_000 } },
      answers: [`page.getByText("never there").waitFor()`],
    });
    expect(result.success).toBe(false);
    expect(performance.now() - started).toBeLessThan(6_000);
  }, 30_000);
});
