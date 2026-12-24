const SECRET_HINTS = ["current-password", "cc-number", "cc-csc"];

const IS_SECRET = `
  const isSecret = (field) => {
    const hints = (field.getAttribute("autocomplete") ?? "").toLowerCase().split(/\\s+/);
    const isPassword = field.getAttribute("type")?.toLowerCase() === "password";
    return isPassword || hints.some((hint) => ${JSON.stringify(SECRET_HINTS)}.includes(hint));
  };
`;

export const SECRET_NAME = new Function(
  "field",
  `${IS_SECRET} return isSecret(field) ? (field.getAttribute("name") ?? "") : undefined;`,
) as (field: unknown) => unknown;

export const SHOWS_SECRET = `
  ${IS_SECRET}
  const goesIntoAddress = (form, button) => {
    const method = button?.getAttribute("formmethod") ?? form.getAttribute("method") ?? "";
    if (["post", "dialog"].includes(method.toLowerCase())) return false;
    const link = document.createElement("a");
    link.href = button?.getAttribute("formaction") || form.getAttribute("action") || "";
    return ["http:", "https:"].includes(link.protocol);
  };
  const isSecretSent = (field) => isSecret(field) && field.value !== "" && field.hasAttribute("name");
  const showsSecret = (form, button) =>
    goesIntoAddress(form, button) && [...form.elements].some(isSecretSent);
`;
