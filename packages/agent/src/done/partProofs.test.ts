import { describe, expect, it } from "vitest";
import { click, control, idle } from "../testing/claims/claimCase.js";
import { cutTask } from "./cutTask.js";
import { partProofs } from "./partProofs.js";
import type { Shown } from "./shown.js";

describe("cutTask", () => {
  it.each([
    [
      "Melde Mia ab 19. Juli an. Sie isst vegetarisch, verträgt keine Nüsse und hat Bronze.",
      ["Melde Mia ab 19. Juli an", "Sie isst vegetarisch", "verträgt keine Nüsse", "hat Bronze"],
    ],
    [
      'Rename it to "Bread, eggs and milk", then save',
      ['Rename it to "Bread, eggs and milk"', "then save"],
    ],
    ["Erstelle „Lauf, Anna“ und öffne sie", ["Erstelle „Lauf, Anna“", "öffne sie"]],
    [
      "Pon el teléfono a 611 222 333 y borra a Pedro",
      ["Pon el teléfono a 611 222 333", "borra a Pedro"],
    ],
    [
      "Between 3 and 5 people on June 12, 2027 for 1,200",
      ["Between 3 and 5 people on June 12, 2027 for 1,200"],
    ],
    ["設定を開く。言語を変える。", ["設定を開く。", "言語を変える。"]],
  ])("cuts %s", (task, parts) => {
    expect(cutTask(task).map(({ text }) => text)).toEqual(parts);
  });

  it("keeps the sentence around a part, which tells what it speaks about", () => {
    const task = 'Open the list. Kim "Kit, Kat" Lee does the lamp and has started, and has paid.';
    expect(cutTask(task).slice(1)).toEqual([
      {
        text: 'Kim "Kit, Kat" Lee does the lamp',
        before: "",
        after: " and has started, and has paid.",
      },
      {
        text: "has started",
        before: 'Kim "Kit, Kat" Lee does the lamp and ',
        after: ", and has paid.",
      },
      {
        text: "and has paid",
        before: 'Kim "Kit, Kat" Lee does the lamp and has started, ',
        after: ".",
      },
    ]);
  });
});

describe("partProofs", () => {
  const page = (text: string, more: Partial<Shown["page"]> = {}): Shown => ({
    page: { url: "http://x/", title: "", text, digest: "", ...more },
    candidates: [],
  });
  const texts = (now: Shown, start?: Shown) =>
    partProofs({ now, start, steps: [] }).map((p) => (p.kind === "page" ? p.text : p.step));

  it("offers only steps that worked, by their number", () => {
    const steps = [idle(click("A")), click("B"), { ...click("C"), outcome: "failed" as const }];
    expect(partProofs({ now: page(""), start: undefined, steps })).toEqual([
      { kind: "step", step: 2 },
    ]);
  });

  it("leaves out what the page said before the run", () => {
    expect(texts(page("Opening hours. Your seat is taken."), page("Opening hours."))).toEqual([
      "Your seat is taken.",
    ]);
  });

  it("keeps a passing message apart from the text around it", () => {
    expect(texts(page("Saved Notes Milk", { alerts: "Saved" }))).toEqual(["Saved", "Notes Milk"]);
  });

  it("offers the state of boxes", () => {
    const now = { ...page(""), candidates: [control("switch", "Night mode", { checked: true })] };
    expect(texts(now)).toEqual(["Night mode switch checked"]);
  });
});
