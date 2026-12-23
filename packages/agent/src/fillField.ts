import type { ElementHandle } from "playwright";
import { FIELD_KEEPS, FIELD_PROBE, FieldProbeSchema } from "@desirepath/perception";
import { ActionError } from "./ActionError.js";
import { toFieldValue } from "./fieldValue.js";

/**
 * Types into a field. A native one with a format of its own (date, color, range ...) gets the value in
 * that format; what it would not keep is refused instead of silently leaving the field empty.
 */
export async function fillField(
  field: ElementHandle,
  written: string,
  timeout: number,
): Promise<void> {
  const probe = FieldProbeSchema.parse(await field.evaluate(FIELD_PROBE));
  if (!probe) return field.fill(written, { timeout });
  const needs = `takes ${probe.format}`;
  const given = toFieldValue(probe.type, written);
  if (given === "ambiguous") {
    throw new ActionError(`${needs}, and the date given can be read in two ways`);
  }
  if (given === "unreadable" || !(await field.evaluate(FIELD_KEEPS, given.value))) {
    throw new ActionError(`${needs}, and the value given is not clearly that`);
  }
  return field.fill(given.value, { timeout });
}
