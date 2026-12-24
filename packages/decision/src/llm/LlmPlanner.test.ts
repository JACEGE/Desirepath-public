import { describe, expect, it } from "vitest";
import { candidate } from "../testing/fixtures.js";
import { plan, request } from "../testing/planning.js";

describe("LlmPlanner validation", () => {
  const one = async (line: string, req = request()) => (await plan([line], req)).result.steps;
  const LOGIN = { candidateId: "c1", kind: "click", target: "Login" };

  it("reads one step per line, keeping later steps", async () => {
    const { result } = await plan(["fill | #0 Item box | Milk | 2", "", "click | Checkout"]);
    expect(result).toEqual({
      done: false,
      reason: "",
      steps: [
        { candidateId: "c0", kind: "fill", target: "Item", text: "Milk | 2" },
        { candidateId: null, kind: "click", target: "Checkout" },
      ],
    });
  });

  it("believes the name when number and name contradict each other", async () => {
    expect(await one("click | #1 Turn on alerts")).toEqual([
      { candidateId: null, kind: "click", target: "Turn on alerts" },
    ]);
    expect(await one('click | #1 "Login button"')).toEqual([LOGIN]);
    expect(await one("click | #1")).toEqual([LOGIN]);
  });

  it("looks for the name of an unknown number", async () => {
    expect(await one("click | #9 Next")).toEqual([
      { candidateId: null, kind: "click", target: "Next" },
    ]);
  });

  it("reads past comments and takes the corrected steps", async () => {
    const lines = ["Let me see.", "click | Wrong", "Wait, that is not it:", "click | #1 Login"];
    expect((await plan(lines)).result.steps).toEqual([LOGIN]);
    const { result } = await plan(["click | #1 Login", "That is all, then it is", "done"]);
    expect(result).toEqual({ done: false, reason: "", steps: [LOGIN], complete: true });
    expect((await plan(["The list is sorted now.", "done"])).result.done).toBe(true);
  });

  it("takes a plan that starts again only once", async () => {
    const again = [
      "click | #1 Login",
      "click | Next",
      "Und nun der ganze Plan:",
      "click | #1 Login",
    ];
    expect((await plan(again)).result.steps).toEqual([LOGIN]);
    const longer = ["fill | Sum | 5", "click | Pay", "Continuing:", "click | #1 Login"];
    const { steps } = (await plan([...longer, "fill | #0 Sum | 5", "click | Pay"])).result;
    expect(steps.map((s) => s.target)).toEqual(["Login", "Sum", "Pay"]);
    const judged = ["done | log in | step 1", "One part is missing.", "click | #1 Login"];
    expect((await plan(judged)).result).toMatchObject({ done: false, steps: [LOGIN] });
  });

  it("keeps the steps before a comment that takes nothing back", async () => {
    const lines = [
      "select | #2 Country | Peru",
      "<page>",
      "Text: Lima",
      "</page>",
      "Wait for the page, then:",
      "click | #1 Login",
    ];
    expect((await plan(lines)).result.steps).toMatchObject([{ text: "Peru" }, LOGIN]);
    const cut = ["click | #1 Login", "hover | #1 Login", "Then:", "click | Next"];
    expect((await plan(cut)).result.steps).toEqual([LOGIN]);
  });

  it("tells a number from a name that starts with digits", async () => {
    expect(await one("click | 1 Login")).toEqual([LOGIN]);
    expect(await one("click | 2 items")).toMatchObject([{ candidateId: null, target: "2 items" }]);
  });

  it("takes off the role the list shows, but only behind a name", async () => {
    expect(await one("click | Prices (tab)")).toMatchObject([{ target: "Prices" }]);
    expect(await one("fill | #0 Item (textbox) | a (link)")).toMatchObject([{ text: "a (link)" }]);
  });

  it("takes the number alone for an element without a name", async () => {
    const candidates = [candidate("c7", "combobox", "", ["select"])];
    const step = { candidateId: "c7", kind: "select", target: "unnamed combobox", text: "Ada" };
    for (const line of ["select | #0 | Ada", "select | #0 (combobox) | Ada"]) {
      expect(await one(line, request({ candidates }))).toEqual([step]);
    }
    expect(await one("click | #1 (button)")).toEqual([LOGIN]);
  });

  it("finds a line of the list that was copied without its number", async () => {
    const more = (id: string, context: string) => ({
      ...candidate(id, "button", "More", ["click"]),
      context,
    });
    const tables = 'Rent tables "big" 2027-05-20 ⋯';
    const candidates = [
      more("c1", "Flyer 2026-05-11 ⋯"),
      more("c2", tables),
      candidate("c3", "link", "More", ["click"]),
    ];
    const pick = async (line: string) =>
      (await one(line, request({ candidates }))).map((s) => [s.candidateId, s.target]);
    const meant = ["c2", `More (${tables})`];
    expect(await pick(`click | More (button) in ${JSON.stringify(tables)}`)).toEqual([meant]);
    expect(await pick(`click | "More" (button) in "Rent tables" | collapsed`)).toEqual([meant]);
    expect(await pick("click | More (link)")).toEqual([["c3", "More"]]);
    expect(await pick("click | More (button)")).toEqual([[null, "More"]]);
    expect(await pick('click | More (button) in "2027 2026"')).toEqual([
      [null, "More (2027 2026)"],
    ]);
    const both = await plan(
      ['click | More (button) in "Flyer"', "Then:", 'click | More (button) in "Rent tables"'],
      request({ candidates }),
    );
    expect(both.result.steps.map((s) => s.candidateId)).toEqual(["c1", "c2"]);
  });

  it("leaves out a click into a text field", async () => {
    expect(await one("click | #0 Item")).toEqual([]);
  });

  it("cuts at a line it cannot read", async () => {
    const login = "click | #1 Login";
    expect((await plan([login, "hover | #1 Login", login])).result.steps).toHaveLength(1);
  });

  it("types a variable by name and a price as text", async () => {
    expect(await one("fill | #0 Item | $username")).toMatchObject([{ variable: "username" }]);
    expect(await one("fill | #0 Item | $nope")).toMatchObject([{ variable: "nope" }]);
    expect(await one("fill | #0 Item | $20")).toMatchObject([{ text: "$20" }]);
    expect(await one("fill | #0 Item | $Oat milk")).toMatchObject([{ text: "Oat milk" }]);
  });

  it("corrects the kind of a single-action element, else cuts", async () => {
    expect(await one("fill | #1 Login | a")).toEqual([LOGIN]);
    const cut = await plan(["fill | #2 Country | de", "click | #1 Login"]);
    expect(cut.result.steps).toEqual([]);
  });

  it("takes done as a verdict only when it comes first", async () => {
    expect((await plan(["done", "click | #1 Login"])).result).toMatchObject({
      done: true,
      proof: [],
    });
    const { result } = await plan(["click | #1 Login", "done"]);
    expect(result).toEqual({ done: false, reason: "", steps: [LOGIN], complete: true });
  });

  it.each([
    ["does not end with done", ["click | #1 Login"]],
    ["says more after it", ["click | #1 Login", "done", "Wait - the list comes first."]],
    ["goes on after it", ["click | #1 Login", "done", "click | Next"]],
    ["holds a line nobody can read", ["click | #1 Login", "drag | #0 Item", "done"]],
    ["needs an element nobody named", ["click | #1 Login", "click | ", "done"]],
    ["is longer than a plan may be", [...Array<string>(16).fill("click | #1 Login"), "done"]],
    ["gives up", ["click | #1 Login", "stuck | sold out", "done"]],
  ])("does not call a plan complete that %s", async (_, lines) => {
    expect((await plan(lines)).result.complete).toBeUndefined();
  });

  it("counts a needless click into a field for nothing", async () => {
    const steps = Array<string>(14).fill("click | #1 Login");
    const lines = ["click | #0 Item", "click | #0 Item", ...steps, "done"];
    expect((await plan(lines)).result).toMatchObject({ complete: true });
  });

  it("reads one proof per part of the task", async () => {
    const lines = [
      "All set.",
      "done | add milk | step 1",
      "done | 2 lists | Milk | checked",
      "done | tea",
    ];
    const { proof, done } = (await plan(lines)).result;
    expect(done).toBe(true);
    expect(proof).toEqual([
      { part: "add milk", shownBy: "step 1" },
      { part: "2 lists", shownBy: "Milk | checked" },
      { part: "tea", shownBy: "" },
    ]);
    const planned = await plan(["click | #1 Login", "done | log in | Log out"]);
    expect(planned.result).toEqual({ done: false, reason: "", steps: [LOGIN], complete: true });
  });

  it("tells why there is no way forward", async () => {
    const { result } = await plan(["stuck | the shop is closed"]);
    expect(result).toEqual({ done: false, reason: "the shop is closed", steps: [] });
  });

  it("takes back and open without an element", async () => {
    const { result } = await plan(["back | Wrong page", "open | /help"]);
    expect(result.steps).toEqual([
      { candidateId: null, kind: "back", target: "Wrong page" },
      { candidateId: null, kind: "open", target: "/help" },
    ]);
  });

  it("takes a wait for a text, an element or just the page", async () => {
    const lines = ["wait | Data loaded", 'wait | "Report" (link)', "wait | 5 seconds", "wait"];
    expect((await plan(lines)).result.steps).toEqual([
      { candidateId: null, kind: "wait", target: "Data loaded", text: "Data loaded" },
      { candidateId: null, kind: "wait", target: "Report", text: "Report" },
      { candidateId: null, kind: "wait", target: "the page to settle" },
      { candidateId: null, kind: "wait", target: "the page to settle" },
    ]);
  });

  it("caps the plan", async () => {
    const { result } = await plan(Array<string>(30).fill("click | #1 Login"));
    expect(result.steps).toHaveLength(15);
  });

  it("keeps the field of a press", async () => {
    expect(await one("press | #0 Item")).toEqual([
      { candidateId: "c0", kind: "press", target: "Item" },
    ]);
  });

  it("adds the card text to the target of a repeated name", async () => {
    const add = { ...candidate("c5", "button", "Add", ["click"]), context: "Blue Mug" };
    const steps = await one("click | #0 Add - Blue Mug", request({ candidates: [add] }));
    expect(steps[0]?.target).toBe("Add (Blue Mug)");
  });
});
