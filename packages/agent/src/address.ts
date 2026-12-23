import { isStableUrl } from "@desirepath/memory";
import { irreversibleText } from "./irreversible.js";
import type { Observation } from "./StateObserver.js";

/** Words of an address that does something when it is merely opened. */
const ACTION_WORDS = new Set(
  (
    "logout signout logoff signoff delete remove destroy clear empty reset revoke cancel unsubscribe " +
    "add create update buy purchase pay order send submit confirm approve accept vote " +
    "abmelden loeschen entfernen kaufen bestellen bezahlen"
  ).split(" "),
);
const ACTION_PAIRS = /\b(log|sign) (out|off)\b/;
/** A variable's placeholder, as planRequest hides values the page shows. */
const PLACEHOLDER = /%[A-Za-z]\w*%/;
const MISSING_PAGE = /\b(404|410|not found|nicht gefunden)\b/i;

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Whether opening the address may already change something. */
function triggersAction(url: URL): boolean {
  const text = decoded(`${url.pathname} ${url.search} ${url.hash}`)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ");
  if (ACTION_PAIRS.test(text) || irreversibleText(text) !== undefined) return true;
  return text.split(" ").some((word) => ACTION_WORDS.has(word));
}

function parse(address: string, base: string): URL | undefined {
  try {
    const { host, protocol } = new URL(base);
    return new URL(address.startsWith(host) ? `${protocol}//${address}` : address, base);
  } catch {
    return undefined;
  }
}

/**
 * The address a planned step may open, or why it may not. `linked` = origins the page links to.
 * Without looking at the target nothing tells what a request does, so doubtful ones are refused.
 */
export function openable(
  address: string,
  from: string,
  linked: readonly string[],
): { url: string } | { refused: string } {
  const url = PLACEHOLDER.test(address) ? undefined : parse(address, from);
  if (!url || !/^https?:$/.test(url.protocol)) return { refused: "is not a usable address" };
  if (url.origin !== new URL(from).origin && !linked.includes(url.origin)) {
    return { refused: "is on a site this page does not link to" };
  }
  if (!isStableUrl(url.href)) return { refused: "holds a one-time token" };
  if (triggersAction(url)) return { refused: "may trigger an action" };
  return { url: url.href };
}

/** The opened address did not lead to a page of its own. */
export function isWrongPage(opened: Observation, url: string): boolean {
  const { page } = opened;
  if (new URL(opened.url).origin !== new URL(url).origin) return true;
  if ((page?.status ?? 200) >= 400 || MISSING_PAGE.test(page?.title ?? "")) return true;
  return opened.candidates.length === 0 && (page?.text ?? "") === "";
}
