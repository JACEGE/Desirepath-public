import type { HistoryEntry } from "@desirepath/core";
import { type ClaimCase, click } from "./claimCase.js";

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
