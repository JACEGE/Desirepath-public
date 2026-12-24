import type { StepChecker } from "@desirepath/core";
import { CascadeGrounder } from "@desirepath/decision";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "../Agent.js";
import type { Harness } from "./harness.js";
import { type Wanted, scriptedPlanner } from "./scriptedPlan.js";
import { throwingDeps } from "./throwingDeps.js";

export type Row = { text: string; buttons?: string[]; links?: string[] };

export type Content = {
  intro?: string;
  lists?: { heading: string; rows: Row[] }[];
  after?: string;
  account?: string;
};

type Setting = {
  path?: string;
  variables?: Record<string, string>;
  stepChecker?: StepChecker | undefined;
};

export const click = (target: string): Wanted => ({ kind: "click", target });

export const sheets = (...texts: string[]): Content => ({
  lists: [{ heading: "Time sheets", rows: texts.map((text) => ({ text, buttons: ["Approve"] })) }],
  after: "The time sheet was approved",
});

export const shop = (rows: Row[], intro = "Good morning, 3 orders today"): Content => ({
  intro,
  lists: [{ heading: "Shop", rows }],
  after: "In your cart: 1 x {item}",
});

export const forSale = (text: string): Row => ({
  text,
  buttons: ["Add to cart"],
  links: ["Details"],
});

async function open(h: Harness, content: Content, path = "rows.html") {
  const page = await h.newPage();
  await page.addInitScript(`window.__now = ${JSON.stringify(content)}`);
  await page.goto(`${h.server.baseUrl}/${path}`);
  return { page, done: () => page.evaluate<string[]>("window.__done") };
}

export async function learn(
  h: Harness,
  lesson: { task: string; steps: Wanted[]; content: Content },
  { path, variables = {} }: Setting = {},
) {
  const store = new SqliteGraphStore(":memory:");
  const { page, done } = await open(h, lesson.content, path);
  const planner = scriptedPlanner([lesson.steps, "done"]);
  const deps = { ...throwingDeps(), planner, grounder: new CascadeGrounder(), store };
  const result = await new Agent(page, { variables }, deps).run(lesson.task);
  return { store, result, done: await done() };
}

export async function repeat(
  h: Harness,
  known: { task: string; store: SqliteGraphStore; content: Content },
  { path, variables = {}, stepChecker }: Setting = {},
) {
  const { page, done } = await open(h, known.content, path);
  const deps = { ...throwingDeps(), store: known.store, stepChecker };
  const result = await new Agent(page, { variables }, deps).replay(known.task);
  return { result, done: await done() };
}
