import type { Box, Candidate, PageHandle } from "@desirepath/core";
import { collectShown, type ShownDocument } from "@desirepath/perception";
import type { ValueMask } from "../script/ValueMask.js";

/** What the page showed right before and right after the picture was taken; undefined = not known. */
export type Seen = readonly ShownDocument[] | undefined;

/** Parts of a value shorter than this occur in ordinary captions. */
const MIN_PART = 4;

/** The page, except that every screenshot also reports what it shows. */
export function watched(page: PageHandle, note: (seen: Seen) => void): PageHandle {
  return {
    url: () => page.url(),
    title: () => page.title(),
    evaluate: (script) => page.evaluate(script),
    screenshot: async (options) => {
      const look = () => collectShown(page).catch(() => undefined);
      const before = await look();
      const png = await page.screenshot(options);
      const after = await look();
      note(before && after && [...before, ...after]);
      return png;
    },
  };
}

/** Boxes of all texts a value runs through, also when it is spread over several elements. */
function valueTexts({ texts }: ShownDocument, mask: ValueMask): Box[] {
  let whole = "";
  const placed = texts.map(({ text, box }) => {
    const start = whole.length;
    whole += `${text} `;
    return { start, end: start + text.length, box };
  });
  const spans = mask.spans(whole);
  const running = placed.filter((t) => spans.some((s) => s.start < t.end && s.end > t.start));
  const chosen = texts.filter((t) => t.choice && mask.field(t.text) !== t.text);
  return [...running, ...chosen].map((t) => t.box);
}

/** Text the OCR read in the picture itself: a value, or a longer part of one. */
export function readsValue(candidate: Candidate, mask: ValueMask): boolean {
  const text = candidate.visibleText?.text ?? "";
  const letters = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  return mask.holds(text) || (letters >= MIN_PART && mask.field(text) !== text);
}

/** Places in the picture that hold a value, may hold one unseen (fields), or cannot be read at all. */
export function privateBoxes(seen: readonly ShownDocument[], mask: ValueMask): Box[] {
  return seen.flatMap((doc) => [...doc.filled, ...doc.unread, ...valueTexts(doc, mask)]);
}

/** Drawings and closed components: only their pixels say what they show. */
export function opaqueBoxes(seen: readonly ShownDocument[]): Box[] {
  return seen.flatMap((doc) => doc.opaque);
}
