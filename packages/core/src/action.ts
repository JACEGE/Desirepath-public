import { z } from "zod";
import { ActionTargetSchema } from "./candidate.js";

const ElementActionSchema = z.object({
  kind: z.enum(["click", "fill", "select"]),
  target: ActionTargetSchema,
  /** Placeholder such as "%email%", never a real value. */
  value: z.string().optional(),
});

export const ActionSchema = z.union([
  ElementActionSchema,
  z.object({ kind: z.literal("goto"), url: z.string().min(1) }),
  z.object({ kind: z.literal("back") }),
]);
export type Action = z.infer<typeof ActionSchema>;

/** Stable, value-independent identity of an action (JSON of a fixed tuple). */
export function actionKey(action: Action): string {
  switch (action.kind) {
    case "goto":
      return JSON.stringify(["goto", action.url]);
    case "back":
      return JSON.stringify(["back"]);
    default:
      return JSON.stringify([
        action.kind,
        action.target.role,
        action.target.name,
        action.target.locator,
      ]);
  }
}
