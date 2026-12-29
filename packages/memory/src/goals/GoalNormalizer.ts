import { type Goal, normalizeGoalText, toGoal } from "@desirepath/core";

/** Maps free-form goal text to a canonical Goal. Swap in an embedding/LLM mapper later. */
export interface GoalNormalizer {
  normalize(text: string, signal?: AbortSignal): Promise<Goal>;
}

const STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "to",
  "please",
  "my",
  "me",
  "i",
  "of",
  "for",
  "in",
  "on",
  "at",
  "into",
  "and",
  "then",
  "now",
  "just",
]);

/** Multi-word phrases first (longest match wins by ordering). */
const DEFAULT_SYNONYMS: readonly (readonly [string, string])[] = [
  ["log into", "login"],
  ["log in", "login"],
  ["sign in", "login"],
  ["signin", "login"],
  ["log out", "logout"],
  ["sign out", "logout"],
  ["signout", "logout"],
  ["check out", "checkout"],
  ["sign up", "register"],
  ["signup", "register"],
  ["create account", "register"],
];

const IN_A_NUMBER = "(?<=\\p{N})\\p{P}(?=\\p{N})";
const MINUS = "(?<![\\p{L}\\p{N}])\\p{Pd}(?=\\p{N})";
/** Signs that only divide words. Others tell tasks apart: "C++" and "C#", "-5" and "5", "5/12" and "5.12". */
const DIVIDER = new RegExp(`(?!${IN_A_NUMBER}|${MINUS}|[#%&*@/\\\\§])\\p{P}`, "gu");

/** v1: lower-case, drop what divides words and stopwords, apply a synonym table. Deterministic, no model. */
export class RuleBasedGoalNormalizer implements GoalNormalizer {
  private readonly synonyms: readonly (readonly [string, string])[];

  constructor(extraSynonyms: readonly (readonly [string, string])[] = []) {
    this.synonyms = [...extraSynonyms, ...DEFAULT_SYNONYMS];
  }

  normalizeSync(text: string): Goal {
    let s = ` ${normalizeGoalText(text).replace(DIVIDER, " ").replace(/\s+/g, " ")} `;
    for (const [phrase, canon] of this.synonyms) s = s.replaceAll(` ${phrase} `, ` ${canon} `);
    const words = s.split(" ").filter((w) => w !== "" && !STOPWORDS.has(w));
    return toGoal(words.length > 0 ? words.join(" ") : normalizeGoalText(text));
  }

  async normalize(text: string): Promise<Goal> {
    return this.normalizeSync(text);
  }
}
