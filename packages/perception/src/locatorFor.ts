/**
 * Locator format (consumed by the Executor via `page.locator(candidate.locator)`):
 *
 *   role=<role>[name="<accessible name>"s]            unique role+name (exact, case-sensitive)
 *   role=<role>[name="<name>"s] >> nth=<i>            role+name shared by several elements; i is the
 *                                                     0-based DOM-order index among a11y-exposed matches
 *   xpath=<absolute xpath>                            last resort (no name / role Playwright cannot match)
 *
 * The name is JSON-quoted, which Playwright's selector parser accepts. Locators are stable across
 * snapshots (unlike candidate ids) so they can be persisted in the navigation graph.
 */
export type LocatorInput = {
  role: string;
  name: string;
  /** Index of the element among all exposed elements with the same role+name (DOM order). */
  nth: number;
  /** Number of exposed elements with the same role+name. */
  count: number;
  xpath: string;
};

/** Roles Playwright's `role=` engine can match. `generic` and unknown roles fall back to xpath. */
const PLAYWRIGHT_ROLES: ReadonlySet<string> = new Set([
  "button",
  "link",
  "textbox",
  "searchbox",
  "combobox",
  "listbox",
  "checkbox",
  "radio",
  "tab",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "switch",
  "option",
  "slider",
  "spinbutton",
  "treeitem",
]);

export function locatorFor(input: LocatorInput): string {
  if (input.name === "" || !PLAYWRIGHT_ROLES.has(input.role)) return `xpath=${input.xpath}`;
  const base = `role=${input.role}[name=${JSON.stringify(input.name)}s]`;
  return input.count > 1 ? `${base} >> nth=${input.nth}` : base;
}
