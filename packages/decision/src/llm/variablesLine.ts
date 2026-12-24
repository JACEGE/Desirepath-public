/** `Variables: email, password`; nothing when there are none. */
export function variablesLine(names: readonly string[]): string {
  return names.length === 0 ? "" : `Variables: ${names.join(", ")}\n`;
}
