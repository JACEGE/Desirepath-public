import type { Observation } from "../StateObserver.js";
import { onlyEchoes } from "./onlyEchoes.js";
import { type FoundStep, twinsOf } from "./plannedSteps.js";
import { isSamePlace } from "./samePlace.js";
import type { Check } from "./stepCheck.js";

function keyOf({ step, candidate }: FoundStep, on: Observation): string {
  const { id, role, name, context } = candidate;
  const twins = twinsOf(candidate, on);
  // Enter in a field is offered under the field's id with an ending.
  const [ownId] = id.split(":");
  const place = [twins.findIndex((c) => c.id === ownId), twins.length];
  const card = context?.replace(/\d+/g, "#");
  return JSON.stringify([step.kind, step.text, step.variable, role, name, card, place]);
}

type Comparison = { on: Observation; check: Check; wasDone?: boolean };

export class Comparisons {
  private readonly made = new Map<string, Comparison>();

  note(found: FoundStep, on: Observation, check: Check): void {
    this.made.set(keyOf(found, on), { on, check });
  }

  /** `typed` = what the run has typed so far. */
  stillValid(found: FoundStep, now: Observation, typed: readonly string[] = []): Check | undefined {
    const known = this.made.get(keyOf(found, now));
    if (!known || !isSamePlace(known.on, now)) return undefined;
    const isAsBefore = isSamePlace(now, known.on) || onlyEchoes(known.on, now, typed);
    const isNewQuestion = known.wasDone && !isAsBefore;
    return isNewQuestion ? undefined : known.check;
  }

  keepOnly(found: FoundStep, on: Observation): void {
    const key = keyOf(found, on);
    const kept = this.made.get(key);
    this.made.clear();
    if (kept) this.made.set(key, { ...kept, wasDone: true });
  }

  clear(): void {
    this.made.clear();
  }
}
