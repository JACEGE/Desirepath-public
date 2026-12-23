import { containsWords } from "@desirepath/decision";

export type SelectOption = { text: string; value: string; disabled: boolean };

/** An option with one of these says the opposite of the words asked for ("No insurance"). */
const DENIES =
  /(?<!\p{L})(no|not|non|none|never|without|except|kein|keine|keinen|nicht|ohne|außer|sans|pas|aucun|aucune|sin|senza|geen|niet|zonder)(?!\p{L})/iu;

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The option a text means: the exact one, else the only one that contains the words asked for. */
export function pickOption(
  options: readonly SelectOption[],
  wanted: string,
): { index: number } | "none" | "several" {
  const usable = options.map((option, index) => ({ ...option, index })).filter((o) => !o.disabled);
  const exact =
    usable.find((o) => o.text === wanted) ??
    usable.find((o) => o.value === wanted) ??
    usable.find((o) => same(o.text, wanted) || same(o.value, wanted));
  if (exact) return { index: exact.index };
  const near = usable.filter(
    (o) => containsWords(o.text, wanted) && (DENIES.test(wanted) || !DENIES.test(o.text)),
  );
  const [only] = near;
  if (!only) return "none";
  return near.length === 1 ? { index: only.index } : "several";
}
