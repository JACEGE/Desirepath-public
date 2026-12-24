import type { HistoryEntry } from "@desirepath/core";
import type { Shown } from "../../done/shown.js";
import { type ClaimCase, click, control } from "./claimCase.js";

/** A finished run, and what it looks like when one thing went wrong. */
export type VariedCase = Pick<ClaimCase, "name" | "task" | "start" | "now" | "steps"> & {
  wrong: readonly (Pick<ClaimCase, "name"> & Partial<Pick<ClaimCase, "now" | "steps">>)[];
};

/** A click on a box, with the state it left behind. */
export const tick = (name: string, checked: boolean, role = "checkbox"): HistoryEntry => ({
  ...click(name),
  role,
  why: checked ? "now checked" : "now unchecked",
});

/** A button that belongs to a row of a table or list. */
export const inRow = (row: string, name = "Edit"): Shown["candidates"][number] => ({
  ...control("button", name),
  context: row,
});

/** The click on such a button. */
export const clickIn = (row: string, name = "Edit"): HistoryEntry => ({
  ...click(name),
  context: row,
});
