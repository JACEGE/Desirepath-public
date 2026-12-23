import type { Candidate, HistoryEntry, PageEvidence, PlanRequest } from "@desirepath/core";
import type { Observation } from "./StateObserver.js";

/** Shorter values would blank out ordinary words. */
const MIN_HIDDEN = 3;

/**
 * Replaces variable values the page shows ("Signed in as ...", a GET query) by their placeholder:
 * a value never reaches a model.
 */
function hider(variables: Readonly<Record<string, string>>): (text: string) => string {
  const pairs = Object.entries(variables)
    .filter(([, value]) => value.length >= MIN_HIDDEN)
    .flatMap(([name, value]) => {
      const encoded = encodeURIComponent(value);
      return [value, encoded, encoded.replace(/%20/g, "+")].map((form) => ({ form, name }));
    })
    .sort((a, b) => b.form.length - a.form.length);
  return (text) => pairs.reduce((out, p) => out.replaceAll(p.form, `%${p.name}%`), text);
}

/** Observations from perceivers without page evidence still tell the planner where it is. */
function evidence(observation: Observation): PageEvidence {
  return observation.page ?? { url: observation.url, title: "", text: "", digest: "" };
}

export function planRequest(args: {
  task: string;
  observation: Observation;
  candidates: readonly Candidate[];
  variables: Readonly<Record<string, string>>;
  history: readonly HistoryEntry[];
}): PlanRequest {
  const hide = hider(args.variables);
  const page = evidence(args.observation);
  return {
    task: args.task,
    page: { ...page, url: hide(page.url), title: hide(page.title), text: hide(page.text) },
    candidates: args.candidates.map((c) => ({
      ...c,
      name: hide(c.name),
      ...(c.context === undefined ? {} : { context: hide(c.context) }),
    })),
    variableNames: Object.keys(args.variables),
    history: args.history.map((h) => ({ ...h, name: hide(h.name) })),
  };
}
