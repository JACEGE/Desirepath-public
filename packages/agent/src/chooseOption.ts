import type { ElementHandle } from "playwright";
import { z } from "zod";
import { ActionError } from "./ActionError.js";
import { pageText } from "./pageText.js";
import { type SelectOption, pickOption } from "./pickOption.js";

const MAX_NAMED = 30;
const MAX_NAMES = 600;

const OptionsSchema = z
  .array(z.object({ text: z.string(), value: z.string(), disabled: z.boolean() }))
  .nullable();

/** Playwright only calls a real function in the page, and this package has no DOM types for one. */
const READ_OPTIONS = new Function(
  "el",
  `const select = el.tagName === "LABEL" && el.control ? el.control : el;
  if (select.tagName !== "SELECT") return null;
  return Array.from(select.options, (o) => ({
    text: o.label.replace(/\\s+/g, " ").trim(),
    value: o.value,
    disabled: o.disabled || (o.parentElement.tagName === "OPTGROUP" && o.parentElement.disabled),
  }));`,
) as (element: unknown) => unknown;

function named(options: readonly SelectOption[]): string {
  const texts = options.filter((o) => !o.disabled && o.text !== "").map((o) => o.text);
  const more = texts.length > MAX_NAMED ? ` and ${texts.length - MAX_NAMED} more` : "";
  return `${pageText(texts.slice(0, MAX_NAMED).join("; "), MAX_NAMES)}${more}`;
}

/**
 * Chooses the option a text means. Without one it fails at once and names what there is: waiting,
 * as Playwright does, does not bring an option that was guessed wrong.
 */
export async function chooseOption(
  field: ElementHandle,
  wanted: string,
  timeout: number,
): Promise<void> {
  const options = OptionsSchema.parse(await field.evaluate(READ_OPTIONS));
  if (!options) {
    throw new ActionError("is not a native select: click it, then click the option");
  }
  const found = pickOption(options, wanted);
  if (typeof found === "string") {
    const why = found === "none" ? "has no such option" : "has several options like that";
    throw new ActionError(`${why}, its options are ${named(options)}`);
  }
  await field.selectOption({ index: found.index }, { timeout });
}
