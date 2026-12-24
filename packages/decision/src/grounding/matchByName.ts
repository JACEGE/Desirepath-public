import type { Candidate } from "@desirepath/core";

/** Words a description of an element adds without saying which one is meant ("Checkout button"). */
const GENERIC_WORDS = new Set(["the", "button", "link", "field", "input", "box", "checkbox"]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "");
}

/** Whether `part` occurs in `whole` as a run of whole words. */
function contains(whole: readonly string[], part: readonly string[]): boolean {
  return part.length > 0 && ` ${whole.join(" ")} `.includes(` ${part.join(" ")} `);
}

/** Whether the text holds the words asked for, whole and in this order. */
export function containsWords(text: string, wanted: string): boolean {
  return contains(words(text), words(wanted));
}

/** Whether two texts are the same but for case and signs; texts of signs alone ("⋯") must be equal. */
export function sameWords(a: string, b: string): boolean {
  const [one, other] = [words(a).join(" "), words(b).join(" ")];
  return one === other && (one !== "" || a.trim() === b.trim());
}

/** Whether the two texts have any word in common that says something. */
export function shareWord(a: string, b: string): boolean {
  const known = new Set(words(a).filter((w) => !GENERIC_WORDS.has(w)));
  return words(b).some((w) => known.has(w));
}

/** Every word of the target that the name lacks is filler or explained by the element's card text. */
function explained(c: Candidate, target: readonly string[]): boolean {
  const known = new Set(words(`${c.name} ${c.context ?? ""}`));
  return target.every((w) => known.has(w) || GENERIC_WORDS.has(w));
}

/** Only filler or a counter remains: "Cart (1)" for "Cart", but never "Add to cart". */
function onlyDecorated(name: readonly string[], target: readonly string[]): boolean {
  const wanted = new Set(target);
  const counted = !target.some((w) => /^\d+$/.test(w));
  return name.every((w) => wanted.has(w) || GENERIC_WORDS.has(w) || (counted && /^\d+$/.test(w)));
}

/**
 * Whether the target can mean this element: one name holds the other as whole words and nothing
 * unexplained is left over on either side. "Cart" is not "Add to cart"; a ranker settles the rest.
 */
function fits(c: Candidate, target: readonly string[]): boolean {
  const name = words(c.name);
  if (contains(name, target)) return onlyDecorated(name, target);
  return contains(target, name) && explained(c, target);
}

/** The checkbox of a row is called by the row's text ("walk the dog"), whatever its own name says. */
function isToggleOf(c: Candidate, target: readonly string[]): boolean {
  if (!["checkbox", "radio", "switch"].includes(c.role)) return false;
  return words(c.context ?? "").join(" ") === target.join(" ");
}

/** The planned target still describes this element. A nameless element agrees with anything. */
export function stillMeant(c: Candidate, target: string): boolean {
  return words(c.name).length === 0 || fits(c, words(target));
}

/**
 * The one candidate the target names: exact name first, else a name that fits. Several matches
 * are told apart by their card text only, never by position.
 */
export function matchByName(
  candidates: readonly Candidate[],
  target: string,
): Candidate | undefined {
  const wanted = words(target);
  if (wanted.length === 0) return undefined;
  const exact = candidates.filter((c) => words(c.name).join(" ") === wanted.join(" "));
  const matches = exact.length > 0 ? exact : candidates.filter((c) => fits(c, wanted));
  const found = matches.length > 0 ? matches : candidates.filter((c) => isToggleOf(c, wanted));
  return found.length === 1 ? found[0] : undefined;
}
