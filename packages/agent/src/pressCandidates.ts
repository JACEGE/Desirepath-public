import type { Candidate } from "@desirepath/core";

const TEXT_ROLES = new Set(["textbox", "searchbox", "combobox"]);

/**
 * The "press Enter" step offered for a text field that holds text (the loop offers it right after
 * the field was filled): same element, only action
 * `press`, id `<id>:enter`. Filling alone never submits a list entry or a search box, and no
 * visible button may exist. Only fields perceived as `fill` targets get one (selects and
 * visual candidates do not); the gate reads the field's `form` before Enter is pressed.
 */
export function pressOffer(field: Candidate): Candidate | undefined {
  if (field.source !== "dom" || !field.actions.includes("fill")) return undefined;
  if (!TEXT_ROLES.has(field.role) || field.status?.filled !== true) return undefined;
  return { ...field, id: `${field.id}:enter`, actions: ["press"] };
}
