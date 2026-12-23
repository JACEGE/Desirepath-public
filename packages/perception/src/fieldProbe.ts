import { z } from "zod";
import { FIELD_FRAGMENT } from "./fieldFragment.js";

/** A native field that only takes one format; null for every other element. */
export const FieldProbeSchema = z.object({ type: z.string(), format: z.string() }).nullable();

/** Playwright only calls a real function in the page, and this package has no DOM types for one. */
export const FIELD_PROBE = new Function(
  "el",
  `${FIELD_FRAGMENT}
  var field = el.tagName === 'LABEL' && el.control ? el.control : el;
  var format = formatOf(field);
  return format ? { type: field.type, format: format } : null;`,
) as (element: unknown) => unknown;

/** Whether the field would keep this value: tried on a copy that is not part of the page. */
export const FIELD_KEEPS = new Function(
  "el",
  "value",
  `var copy = (el.tagName === 'LABEL' && el.control ? el.control : el).cloneNode();
  copy.value = value;
  return copy.value === value || (value !== '' && copy.value !== '' && Number(copy.value) === Number(value));`,
) as (element: unknown, value: string) => boolean;
