import type { Transition } from "@desirepath/core";
import type { ValueMask } from "../script/ValueMask.js";

/** Fields that identify something to the agent itself or hold one of our own words, never page text. */
const OWN_WORDS = new Set([
  "id",
  "candidateId",
  "chosenId",
  "marks",
  "hash",
  "digest",
  "rowHash",
  "pathHash",
  "origin",
  "kind",
  "role",
  "actions",
  "source",
  "landmark",
  "outcome",
  "now",
  "decidedBy",
  "by",
  "do",
  "variable",
  "variableNames",
  "placeholder",
]);

/** The longest text the graph and the records accept there; a variable's name can be longer than its value. */
const LONGEST = new Map([
  ["label", 60],
  ["visibleText", 60],
  ["submits", 80],
]);

type Change = (text: string) => string;

function walk(value: unknown, change: Change): unknown {
  if (typeof value === "string") return change(value);
  if (Array.isArray(value)) return value.map((item) => walk(item, change));
  if (value instanceof Error) return change(String(value));
  if (typeof value !== "object" || value === null) return value;
  if (Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, walkField(key, item, change)]),
  );
}

function walkField(key: string, item: unknown, change: Change): unknown {
  if (OWN_WORDS.has(key)) return item;
  const longest = LONGEST.get(key);
  return walk(item, longest === undefined ? change : (text) => change(text).slice(0, longest));
}

/** The same data with every text in it masked, so that a new field cannot be forgotten. */
export function maskDeep<T>(mask: ValueMask, data: T): T {
  return mask.empty ? data : (walk(data, (text) => mask.text(text)) as T);
}

/** A stored edge with the real name of its control: what the page of this user shows. */
export function revealTarget(mask: ValueMask, edge: Transition): Transition {
  if (!("target" in edge.action)) return edge;
  const target = walk(edge.action.target, (text) => mask.reveal(text));
  return { ...edge, action: { ...edge.action, target: target as typeof edge.action.target } };
}
