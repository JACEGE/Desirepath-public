import type { Action, ActionTarget, Candidate, Goal } from "@desirepath/core";
import type { PlaceholderTextFiller } from "@desirepath/decision";
import type { ExecStep } from "./Executor.js";
import { textOf } from "./vision/visibleText.js";

export type ResolvedAction = {
  /** Value-free form that is recorded in the graph (placeholders only). */
  action: Action;
  /** What the executor actually runs (real values). */
  exec: ExecStep;
  usedLlm: boolean;
  /** Typed literal that is not a variable's value: shown to models in the history. */
  typed?: string;
};

/** How a chosen candidate is remembered in the graph (the label only counts for visual ones). */
export function elementTarget(candidate: Candidate, modelLabel?: string): ActionTarget {
  const label = candidate.source === "vision" ? cleanLabel(modelLabel) : undefined;
  const visibleText = candidate.source === "vision" ? textOf(candidate) : undefined;
  return {
    role: candidate.role,
    // What a select shows now is no name to remember it by.
    name: candidate.nameFrom === "choice" ? "" : candidate.name,
    locator: candidate.locator,
    ...(candidate.rowHash ? { rowHash: candidate.rowHash } : {}),
    ...(label ? { label } : {}),
    ...(visibleText ? { visibleText } : {}),
  };
}

/** The perceived element's id; a "press Enter" offer stands for its field. */
export function elementIdOf(candidate: Candidate): string {
  return candidate.id.replace(/:enter$/, "");
}

export function kindOf(candidate: Candidate): "click" | "fill" | "select" | "press" {
  if (candidate.actions.includes("press")) return "press";
  if (candidate.actions.includes("fill")) return "fill";
  if (candidate.actions.includes("select")) return "select";
  return "click";
}

/** The model's label for a visual control: one line, at most 60 chars (what the schema allows). */
function cleanLabel(label: string | undefined): string | undefined {
  const clean = label?.replace(/\s+/g, " ").trim().slice(0, 60);
  return clean ? clean : undefined;
}

/**
 * Turns a chosen candidate into the recorded action (placeholder) and the executable step (value).
 * Fill/select values come from the TextFiller; literal values it invents are executed but not recorded.
 */
export class ActionResolver {
  constructor(
    private readonly filler: PlaceholderTextFiller,
    private readonly variables: Readonly<Record<string, string>>,
  ) {}

  async resolve(
    args: { candidate: Candidate; goal: Goal; label?: string },
    signal: AbortSignal,
  ): Promise<ResolvedAction> {
    const { candidate, goal } = args;
    const kind = kindOf(candidate);
    const target = elementTarget(candidate, args.label);
    if (kind === "click" || kind === "press") {
      return {
        action: { kind, target },
        exec: { kind, locator: candidate.locator, elementId: elementIdOf(candidate) },
        usedLlm: false,
      };
    }
    const fill = await this.filler.resolve(
      { field: candidate, goal, variables: this.variables },
      signal,
    );
    const action: Action =
      fill.placeholder === undefined ? { kind, target } : { kind, target, value: fill.placeholder };
    return {
      action,
      exec: {
        kind,
        locator: candidate.locator,
        value: fill.value,
        elementId: elementIdOf(candidate),
      },
      usedLlm: fill.usedLlm,
    };
  }
}
