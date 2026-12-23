import { type Transition, sameState } from "@desirepath/core";

/**
 * The Enter (or "Add" click) after typing a literal is the same element every time, so in the graph
 * "type milk, Enter, type dog, Enter" would keep one Enter edge and replay it in the wrong place.
 * Stamping the literal of the fill onto the step that commits it keeps one edge per item, in order.
 * A click only counts while the page stays in its state; replay ignores the literal on both.
 */
export function keyedByFill(step: Transition, previous: Transition | undefined): Transition {
  const fill = previous?.action;
  const { action } = step;
  if (fill?.kind !== "fill" || fill.literal === undefined) return step;
  const commits =
    (action.kind === "press" && action.target.locator === fill.target.locator) ||
    (action.kind === "click" && sameState(step.from, step.to));
  return commits ? { ...step, action: { ...action, literal: fill.literal } } : step;
}
