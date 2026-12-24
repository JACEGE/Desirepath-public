import { z } from "zod";

/** One executed step of the current run, as shown to the decision model. Never holds variable values. */
export const HistoryEntrySchema = z.object({
  kind: z.enum(["click", "fill", "select", "press", "wait"]),
  role: z.string(),
  name: z.string(),
  /** Only for one of several equal controls: the text of its card or row. */
  context: z.string().optional(),
  /** Viewport position ("x=44,y=44") of a vision target, which has no readable name. */
  at: z.string().optional(),
  /** What the model said the chosen vision element is ("red color swatch"): its only memory of the step. */
  label: z.string().optional(),
  /** Variable placeholder that was typed, e.g. "%username%". */
  placeholder: z.string().optional(),
  /** Literal text that was typed or chosen, when it is not a variable's value. */
  text: z.string().optional(),
  /** `failed` = the action could not be carried out (covered, gone, timed out). */
  outcome: z.enum(["state changed", "no visible change", "failed"]),
  /** What the click left a checkbox, tab or menu in. */
  now: z
    .enum(["checked", "unchecked", "selected", "deselected", "expanded", "collapsed"])
    .optional(),
  /** Why it failed, without any variable's value; page text in it is inside <page> tags. */
  why: z.string().optional(),
});
export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;
