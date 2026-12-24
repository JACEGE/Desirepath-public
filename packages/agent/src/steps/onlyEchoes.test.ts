import type { Candidate } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import type { Observation } from "../StateObserver.js";
import { element } from "../testing/watchedSteps.js";
import { onlyEchoes } from "./onlyEchoes.js";

const URL = "http://x/list";
const field = element("c1", "textbox", "New entry");
const tick = (name: string, id = name) => element(id, "checkbox", `Tick ${name}`);

type Page = { text: string; more?: Candidate[]; url?: string; dialog?: string };
const page = ({ text, more = [], url = URL, dialog }: Page): Observation => ({
  url,
  state: { version: 2, origin: "http://x", hash: text },
  candidates: [field, ...more],
  page: {
    url,
    title: "",
    text,
    digest: text,
    ...(dialog === undefined ? {} : { dialog: { text: dialog, buttons: 1 } }),
  },
});

const TYPED = ["Milk", "Rye bread"];
const yes = (id: string) => element(id, "button", "Yes");
const BEFORE = page({ text: "My list: milk yes", more: [tick("Milk"), yes("y1")] });
const text = "My list: milk yes rye bread";
const AFTER = { text, more: [tick("Milk"), yes("y1"), tick("Rye bread")] };

describe("a page that got one more entry", () => {
  it("only echoes what the run typed", () => {
    expect(onlyEchoes(BEFORE, page(AFTER), TYPED)).toBe(true);
  });

  it("does so, too, when only the card of the new control says it", () => {
    const remove = (id: string, context?: string) => ({
      ...element(id, "button", "Remove"),
      ...(context === undefined ? {} : { context }),
    });
    const one = page({ text: "My list: milk remove", more: [remove("r1", "milk")] });
    const two = page({
      text: "My list: milk remove rye bread remove",
      more: [remove("r1", "milk"), remove("r2", "rye bread")],
    });
    expect(onlyEchoes(one, two, TYPED)).toBe(true);
  });

  it.each<[string, Page]>([
    ["the run did not type it", { ...AFTER, more: [tick("Milk"), yes("y1"), tick("Ham")] }],
    [
      "another control came with it",
      { ...AFTER, more: [...AFTER.more, element("a1", "button", "List")] },
    ],
    ["one more of an old control came with it", { ...AFTER, more: [...AFTER.more, yes("y2")] }],
    ["the page says something else, too", { ...AFTER, text: `${text} Choose an account first` }],
    ["something it said is gone", { ...AFTER, text: "Our list: rye bread yes" }],
    ["a control is gone", { ...AFTER, more: [yes("y1"), tick("Rye bread")] }],
    ["a dialog came up", { ...AFTER, dialog: "My list" }],
    ["it has another address", { ...AFTER, url: "http://x/other" }],
    ["nothing came", { text: "My list: milk yes", more: [tick("Milk"), yes("y1")] }],
  ])("does not when %s", (_, now) => {
    expect(onlyEchoes(BEFORE, page(now), TYPED)).toBe(false);
  });
});
