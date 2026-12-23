import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { LlmPlanner } from "@desirepath/decision";
import { createFakeLanguageModel, promptText } from "@desirepath/decision/testing";
import { DomPerceiver } from "@desirepath/perception";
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
  await page.goto(`${h.server.baseUrl}/native-fields.html`);
  return page;
}
const fill = (target: string, text: string): Wanted => ({ kind: "fill", target, text });
const SAVE: Wanted = { kind: "click", target: "Save" };

describe("native fields with a format of their own", () => {
  it("lists them with their format, but no file field", async () => {
    const seen = await new DomPerceiver().perceive(await open(), new AbortController().signal);
    expect(seen.map((c) => [c.name, c.actions.join(), c.format])).toEqual([
      ["Birthday", "fill", "YYYY-MM-DD from 1900-01-01"],
      ["Pick-up time", "fill", "HH:MM (24 h)"],
      ["Appointment", "fill", "YYYY-MM-DDTHH:MM"],
      ["Card valid until", "fill", "YYYY-MM"],
      ["Holiday week", "fill", "YYYY-Www"],
      ["Badge color", "fill", "#rrggbb"],
      ["Volume", "fill", "a number from 0 to 10"],
      ["Guests", "fill", "a number to 8"],
      ["More options", "click", undefined],
      ["Save", "click", undefined],
    ]);
    expect(seen.find((c) => c.name === "Badge color")?.status).toEqual({});
    expect(seen.find((c) => c.name === "More options")?.status).toEqual({ expanded: false });
  }, 30_000);

  it("fills all of them from commonly written values, a variable included", async () => {
    const page = await open();
    const { result } = await runScripted({
      page,
      plans: [
        [
          { kind: "fill", target: "Birthday", variable: "born" },
          fill("Pick-up time", "2:30 pm"),
          fill("Appointment", "12 June 2027 14:30"),
          fill("Card valid until", "June 2027"),
          fill("Holiday week", "week 24 2027"),
          fill("Badge color", "#FF0000"),
          fill("Volume", "7"),
          fill("Guests", "3"),
          { kind: "click", target: "More options" },
          fill("Nickname", "Jo"),
          SAVE,
        ],
        "done",
      ],
      answers: [],
      config: { variables: { born: "14.03.2015" } },
    });
    expect(result).toMatchObject({ success: true, steps: 11 });
    expect(await page.evaluate("window.__saved")).toEqual({
      birthday: "2015-03-14",
      pickup: "14:30",
      appointment: "2027-06-12T14:30",
      valid: "2027-06",
      week: "2027-W24",
      color: "#ff0000",
      volume: "7",
      guests: "3",
      nickname: "Jo",
    });
  }, 30_000);

  it("tells the planner the format when a date is ambiguous, and takes the corrected one", async () => {
    const page = await open();
    const model = createFakeLanguageModel((prompt, i) =>
      i === 0
        ? "fill | #0 Birthday | 03/04/2027\nclick | #9 Save"
        : prompt.includes("Saved")
          ? "done | plan the trip | Saved"
          : "fill | #0 Birthday | 2027-04-03\nclick | #9 Save",
    );
    const { result } = await runScripted({
      page,
      plans: [],
      answers: [],
      deps: { planner: new LlmPlanner({ model }) },
    });
    expect(result).toMatchObject({ success: true, steps: 2, llmCalls: 3 });
    const prompts = model.doGenerateCalls.map((call) => promptText(call.prompt));
    expect(prompts[0]).toContain("#0 Birthday (textbox) | fill | takes YYYY-MM-DD from 1900-01-01");
    expect(prompts[1]).toContain(
      'filled textbox "Birthday" with "03/04/2027" -> failed: takes YYYY-MM-DD from 1900-01-01, and the date given can be read in two ways',
    );
  }, 30_000);

  it("never tells what a variable holds when it does not fit, and refuses what would not be kept", async () => {
    const page = await open();
    const born: Wanted = { kind: "fill", target: "Birthday", variable: "born" };
    const { result, planner, prompts } = await runScripted({
      page,
      plans: [[born], [fill("Volume", "99")], [born], "done"],
      answers: [
        `page.getByLabel("Birthday").fill($born)`,
        `page.getByLabel("Birthday").fill("12 June 2027")`,
      ],
      config: { variables: { born: "03/04/1999" } },
    });
    expect(result.success).toBe(true);
    const told = JSON.stringify([planner.requests, prompts]);
    expect(told).toContain("takes a number from 0 to 10, and the value given is not clearly that");
    expect(prompts[0]).toContain('textbox "Birthday" takes YYYY-MM-DD');
    expect(prompts[1]).toContain("line 1 failed: the element takes YYYY-MM-DD");
    expect(told).not.toContain("1999");
    expect(await page.getByLabel("Birthday").inputValue()).toBe("2027-06-12");
  }, 30_000);
});
