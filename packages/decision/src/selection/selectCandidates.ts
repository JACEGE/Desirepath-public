import type { Candidate, HistoryEntry } from "@desirepath/core";
import { wordsOf } from "./words.js";

/** Candidates shown to a model unless configured otherwise. */
export const DEFAULT_MAX_CANDIDATES = 100;

export type Selection = {
  /** At most `limit` candidates, in the order they were offered (DOM order). */
  shown: Candidate[];
  /** How many candidates did not fit; the model is told, never silently cut. */
  omitted: number;
};

export type SelectionRequest = {
  goal: string;
  history?: readonly HistoryEntry[] | undefined;
  candidates: readonly Candidate[];
  limit: number;
};

const GOAL_WEIGHT = 3;
const HISTORY_WEIGHT = 1;
/** Of the limit: this share goes to the best word matches, one sixth each to the groups below. */
const RELEVANCE_SHARE = 0.5;
const GROUP_SHARE = 1 / 6;
const LANDMARKS = new Set(["navigation", "banner", "search"]);
const CONTROL_ROLES = new Set(["textbox", "searchbox", "combobox", "checkbox", "radio", "switch"]);

function inViewport(c: Candidate): boolean {
  return c.status?.offscreen !== true;
}
function isLandmark(c: Candidate): boolean {
  return c.landmark !== undefined && LANDMARKS.has(c.landmark);
}
function isControl(c: Candidate): boolean {
  return c.actions.some((a) => a !== "click") || CONTROL_ROLES.has(c.role);
}

function historyWords(history: readonly HistoryEntry[] | undefined): Set<string> {
  const parts = (history ?? []).map((e) => `${e.name} ${e.label ?? ""} ${e.placeholder ?? ""}`);
  return wordsOf(parts.join(" "));
}

/**
 * Word overlap with the goal (heavier) and with the steps done so far, each word weighted by how
 * rare it is among the candidates (a word that half of the page's links share, like the API's
 * class name, says little; "textContent" says a lot).
 */
function scoreAll(candidates: readonly Candidate[], goal: Set<string>, history: Set<string>) {
  const words = candidates.map((c) => wordsOf(`${c.role} ${c.name} ${c.context ?? ""}`));
  const frequency = new Map<string, number>();
  for (const set of words) for (const w of set) frequency.set(w, (frequency.get(w) ?? 0) + 1);
  return words.map((set) => {
    let score = 0;
    for (const word of set) {
      const weight = goal.has(word) ? GOAL_WEIGHT : history.has(word) ? HISTORY_WEIGHT : 0;
      score += weight * Math.log(1 + candidates.length / (frequency.get(word) ?? 1));
    }
    return score;
  });
}

/**
 * Chooses which candidates a model sees when the page has more than `limit` of them. Half of the
 * room goes to the best word matches with the goal and the history; the rest is shared between
 * what is in the viewport, landmark regions (navigation, banner, search) and form controls, so a
 * target the words do not name ("Sign in" for "log in") still has a way in; what is left is filled
 * by relevance, then by position. The result keeps the original order.
 */
export function selectCandidates(req: SelectionRequest): Selection {
  const { candidates, limit } = req;
  if (candidates.length <= limit) return { shown: [...candidates], omitted: 0 };
  const goal = wordsOf(req.goal);
  const history = historyWords(req.history);
  const scores = scoreAll(candidates, goal, history);
  const byRelevance = candidates
    .map((_, index) => index)
    .sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0) || a - b);
  const chosen = new Set<number>();
  const take = (order: readonly number[], quota: number, accept: (i: number) => boolean): void => {
    let added = 0;
    for (const i of order) {
      if (added >= quota || chosen.size >= limit) return;
      if (chosen.has(i) || !accept(i)) continue;
      chosen.add(i);
      added += 1;
    }
  };
  const at = (i: number): Candidate => candidates[i] as Candidate;
  const group = Math.floor(limit * GROUP_SHARE);
  const inOrder = candidates.map((_, index) => index);
  // What lies over the page may have to go first, and it is often the last thing in the document.
  take(inOrder, group, (i) => at(i).landmark === "dialog");
  take(byRelevance, Math.ceil(limit * RELEVANCE_SHARE), (i) => (scores[i] ?? 0) > 0);
  take(inOrder, group, (i) => isControl(at(i)));
  take(inOrder, group, (i) => isLandmark(at(i)));
  take(inOrder, group, (i) => inViewport(at(i)));
  take(byRelevance, limit, () => true);
  const shown = [...chosen].sort((a, b) => a - b).map(at);
  return { shown, omitted: candidates.length - shown.length };
}
