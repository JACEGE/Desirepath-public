import { z } from "zod";
import { ActionTargetSchema } from "./candidate.js";

const ElementActionSchema = z.object({
  /** `press` = the Enter key in a text field (nothing else can be pressed); it can submit the field's form. */
  kind: z.enum(["click", "fill", "select", "press"]),
  target: ActionTargetSchema,
  /** Placeholder such as "%email%", never a real value. */
  value: z.string().optional(),
  /** Text from the goal ("Thor Hammer"), perhaps written in another way, so it may be stored. Never a variable's value. */
  literal: z.string().optional(),
  pathHash: z.string().optional(),
});

export const ActionSchema = z.union([
  ElementActionSchema,
  z.object({ kind: z.literal("goto"), url: z.string().min(1) }),
  z.object({ kind: z.literal("back") }),
  /** Until the text or an element of that name is there; without one until the page is quiet. */
  z.object({ kind: z.literal("wait"), text: z.string().optional() }),
]);
export type Action = z.infer<typeof ActionSchema>;

/**
 * Stable, value-independent identity of an action (JSON of a fixed tuple). A literal is part of it:
 * typing "buy milk" and typing "walk the dog" into one field are two steps.
 */
export function actionKey(action: Action): string {
  switch (action.kind) {
    case "goto":
      return JSON.stringify(["goto", action.url]);
    case "back":
      return JSON.stringify(["back"]);
    case "wait":
      return JSON.stringify(["wait", ...(action.text === undefined ? [] : [action.text])]);
    default:
      return JSON.stringify([
        action.kind,
        action.target.role,
        action.target.name,
        action.target.locator,
        ...(action.literal === undefined ? [] : [action.literal]),
        ...(action.target.rowHash ? ["row", action.target.rowHash.read ?? ""] : []),
        ...(action.pathHash === undefined ? [] : ["path", action.pathHash]),
      ]);
  }
}
