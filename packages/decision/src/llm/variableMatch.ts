/** Extra words (de/en) that identify the same kind of field as a variable name. */
const SYNONYMS: Record<string, readonly string[]> = {
  email: ["email", "mail", "e-mail", "emailadresse"],
  password: ["password", "passwort", "kennwort", "pwd", "pass"],
  username: ["username", "user", "login", "benutzername", "benutzer", "nutzername"],
  name: ["name", "fullname", "vorname", "nachname"],
  phone: ["phone", "telefon", "tel", "mobile", "handy"],
  message: ["message", "nachricht", "comment", "kommentar"],
};

const PLACEHOLDER_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9äöüß-]+/)
    .filter((t) => t.length > 0);
}

/**
 * Returns the variable whose name (or a known synonym) is a word of the field's accessible name,
 * e.g. field "Email" -> variable "email", field "Passwort" -> "password". Exact word matches only,
 * so "Email" never matches variable "name". Undefined when nothing matches.
 */
export function matchVariable(
  fieldName: string,
  variableNames: readonly string[],
): string | undefined {
  const words = new Set(tokens(fieldName));
  for (const key of variableNames) {
    const lower = key.toLowerCase();
    const aliases = SYNONYMS[lower] ?? [];
    if ([lower, ...aliases].some((a) => words.has(a))) return key;
  }
  return undefined;
}

/** `%key%` if key is placeholder-safe (what the graph store accepts), else undefined. */
export function placeholderFor(key: string): string | undefined {
  return PLACEHOLDER_NAME.test(key) ? `%${key}%` : undefined;
}
