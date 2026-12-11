import type { Candidate, Goal } from "@desirepath/core";

/**
 * What typing into a field needs: the real `value` to execute and, when it came from a
 * configured variable, the `placeholder` (e.g. "%email%") that is safe to store in the graph.
 * Literal values the LLM invented have no placeholder and must not be stored.
 */
export type TextFill = {
  value: string;
  placeholder?: string;
  usedLlm: boolean;
};

/**
 * Richer sibling of core's TextFiller (core stays untouched): same inputs plus an AbortSignal,
 * returns both the executable value and the recordable placeholder.
 */
export interface PlaceholderTextFiller {
  resolve(
    args: {
      field: Candidate;
      goal: Goal;
      variables: Readonly<Record<string, string>>;
    },
    signal: AbortSignal,
  ): Promise<TextFill>;
}
