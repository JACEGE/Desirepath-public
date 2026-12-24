import type { Locator, Page } from "playwright";
import type { Candidate } from "@desirepath/core";
import { shareWord } from "@desirepath/decision";
import { ENTER_FRAME, walkFrames } from "@desirepath/perception";
import type { ValueMask } from "./ValueMask.js";

const SNAPSHOT_MS = 2_000;
const MAX_PAGE = 6_000;
/** Lines shown around one that shares a word with the stuck step. */
const AROUND = 8;

const FIELD = String.raw`(?:textbox|searchbox|spinbutton|combobox)`;
const NAMED = String.raw`(?: "(?:[^"\\]|\\.)*")?(?: \[[^\]]*\])*`;
/** `- textbox "Email": me@example.com`: what a field holds is only shown when asked for. */
const FIELD_VALUE = new RegExp(`^(\\s*- '?${FIELD}${NAMED}'?): .+$`);
/** The same line in a shape not foreseen: cut at the first colon. */
const FIELD_LINE = new RegExp(`^(\\s*- '?${FIELD}\\b[^:]*):.*\\S.*$`);

function withoutValue(line: string): string {
  if (FIELD_VALUE.test(line)) return line.replace(FIELD_VALUE, "$1: (filled)");
  if (new RegExp(`^\\s*- '?${FIELD}${NAMED}'?:?$`).test(line)) return line;
  return line.replace(FIELD_LINE, "$1: (filled)");
}

/** The accessibility outline of one part of the page, without field contents and link addresses. */
export async function outlineOf(part: Locator, mask: ValueMask): Promise<string> {
  const snapshot = await part.ariaSnapshot({ timeout: SNAPSHOT_MS });
  const lines = snapshot.split("\n").filter((line) => !/^\s*- \/url:/.test(line));
  return mask.text(lines.map(withoutValue).join("\n"));
}

/** Keeps what is near the words of the stuck step, then the beginning, in page order. */
function shorten(outline: string, wanted: string): string {
  if (outline.length <= MAX_PAGE) return outline;
  const lines = outline.split("\n");
  const near = lines.flatMap((line, i) => (shareWord(wanted, line) ? [i] : []));
  const order = [
    ...near,
    ...near.flatMap((i) => Array.from({ length: 2 * AROUND + 1 }, (_, k) => i - AROUND + k)),
    ...lines.keys(),
  ];
  const kept = new Set<number>();
  let size = 0;
  for (const i of order) {
    const line = lines[i];
    if (line === undefined || kept.has(i)) continue;
    size += line.length + 1;
    if (size > MAX_PAGE) break;
    kept.add(i);
  }
  const shown = [...kept].sort((a, b) => a - b);
  const text = shown.map((i, k) => (k > 0 && shown[k - 1] !== i - 1 ? "...\n" : "") + lines[i]);
  return `${text.join("\n")}\n(parts left out, "..." marks where)`;
}

/** `xpath=/html[1]/body[1]/iframe[2]` as CSS: the language has no XPath. */
function cssOf(selector: string): string {
  if (!selector.startsWith("xpath=/")) return selector;
  return selector
    .slice("xpath=/".length)
    .split("/")
    .map((part) => part.replace(/\[(\d+)\]$/, ":nth-of-type($1)"))
    .join(" > ");
}

function frameCalls(prefix: string): string {
  const selectors = prefix.split(ENTER_FRAME).filter((s) => s !== "");
  return `page${selectors.map((s) => `.frameLocator(${JSON.stringify(cssOf(s))})`).join("")}`;
}

/** What the outline does not say: the format some fields need. */
export function formatNotes(candidates: readonly Candidate[], mask: ValueMask): string {
  const notes = candidates.flatMap((c) =>
    c.format ? [`${c.role} ${c.nameFrom ? "next to " : ""}"${c.name}" takes ${c.format}`] : [],
  );
  return notes.length === 0 ? "" : mask.text(`\nFormats:\n${notes.join("\n")}`);
}

/** The whole page and every visible frame in it, each with the calls that lead into it. */
export async function pageOutline(page: Page, wanted: string, mask: ValueMask): Promise<string> {
  const unreadable = (): string => "(cannot be read)";
  const top = await outlineOf(page.locator("body"), mask).catch(unreadable);
  const frames = await walkFrames(page, async () => true);
  const inner = await Promise.all(
    frames.map(async ({ prefix }) => {
      const outline = await outlineOf(page.locator(`${prefix}body`), mask).catch(unreadable);
      return `Inside ${mask.text(frameCalls(prefix))}:\n${outline}`;
    }),
  );
  return shorten([top, ...inner].join("\n"), wanted);
}
