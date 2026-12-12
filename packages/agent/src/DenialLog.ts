import type { Action, Candidate } from "@desirepath/core";
import { irreversibleText } from "./irreversible.js";
import { normalizeText } from "./vision/visibleText.js";

type Clicked = Pick<Candidate, "role" | "name" | "visibleText"> &
  Partial<Pick<Candidate, "actions">>;

/** The forms a click's meaning is remembered by (never coordinates): role+name, and what it says. */
function meanings(candidate: Clicked, action?: Action): { named: string; said: string[] } {
  const target = action && "target" in action ? action.target : undefined;
  const said = [target?.label, target?.visibleText, candidate.visibleText?.text]
    .map((t) => (t === undefined ? "" : normalizeText(t)))
    .filter((t) => t !== "");
  // Enter in a field is another thing than the field: denying one must not hide the other.
  const press = action?.kind === "press" || (!action && candidate.actions?.[0] === "press");
  return {
    named: `${press ? "press|" : ""}${candidate.role}|${candidate.name}`.toLowerCase(),
    said,
  };
}

/**
 * The irreversible clicks the user (or the absence of a `confirm` callback) denied during one run.
 * A denial holds for the whole run, recovery included, by MEANING: the control's role and name, or
 * the model's label / the OCR text of a visual one. A detector that draws the same "Pay now" box a few
 * pixels further left on the next frame is the same control and is not asked about again.
 */
export class DenialLog {
  private readonly keys = new Set<string>();
  private readonly what: string[] = [];

  /** True when this click means something that was denied before. */
  denied(action: Action, candidate: Clicked): boolean {
    return this.matches(meanings(candidate, action));
  }

  /** True when the candidate alone (no model label yet) is a control denied before: do not offer it. */
  isDenied(candidate: Clicked): boolean {
    return this.matches(meanings(candidate));
  }

  /** Remembers a denied click. Texts count only when they read like an irreversible action. */
  remember(action: Action, candidate: Clicked): void {
    const { named, said } = meanings(candidate, action);
    for (const key of [named, ...said.filter((s) => irreversibleText(s) !== undefined)]) {
      this.keys.add(key);
    }
    const target = "target" in action ? action.target : undefined;
    const shown =
      target?.label ?? candidate.visibleText?.text ?? target?.visibleText ?? candidate.name;
    if (!this.what.includes(shown)) this.what.push(shown);
  }

  /** The denied actions for a run's failure reason, or undefined when nothing was denied. */
  summary(): string | undefined {
    if (this.what.length === 0) return undefined;
    const list = this.what.slice(0, 3).map((w) => JSON.stringify(w));
    return `denied irreversible action ${list.join(", ")}`;
  }

  private matches(m: { named: string; said: string[] }): boolean {
    return [m.named, ...m.said].some((k) => this.keys.has(k));
  }
}
