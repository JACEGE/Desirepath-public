import { type Box, BoxSchema, type FrameHandle, type PageHandle } from "@desirepath/core";
import { z } from "zod";
import { FRAME_PLACE, SHOWN_SCRIPT } from "./shownScript.js";

/** A frame that has not answered by then counts as unreadable. */
const FRAME_LIMIT_MS = 250;

const DocumentSchema = z.object({
  /** `choice` = what a select shows or stands for. */
  texts: z.array(z.object({ text: z.string(), box: BoxSchema, choice: z.boolean() })),
  filled: z.array(BoxSchema),
  opaque: z.array(BoxSchema),
});

/** What one document shows in a picture of the viewport, in main-page viewport coordinates. */
export type ShownDocument = z.infer<typeof DocumentSchema> & {
  /** Frames nobody could look into. */
  unread: Box[];
};

const PlaceSchema = z.object({
  outer: BoxSchema,
  x: z.number(),
  y: z.number(),
  plain: z.boolean(),
});

type Point = { x: number; y: number };

const moved = (box: Box, by: Point): Box => ({ ...box, x: box.x + by.x, y: box.y + by.y });

function limited<T>(work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("the frame does not answer")), FRAME_LIMIT_MS);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

async function readDocument(
  source: Pick<PageHandle, "evaluate">,
  at: Point,
): Promise<ShownDocument> {
  const { texts, filled, opaque } = DocumentSchema.parse(await source.evaluate(SHOWN_SCRIPT));
  return {
    texts: texts.map((t) => ({ ...t, box: moved(t.box, at) })),
    filled: filled.map((box) => moved(box, at)),
    opaque: opaque.map((box) => moved(box, at)),
    unread: [],
  };
}

async function readFrame(frame: FrameHandle, parent: Point): Promise<ShownDocument[]> {
  // A frame that is gone is not in the picture either.
  const element = await frame.frameElement().catch(() => undefined);
  if (!element) return [];
  const place = PlaceSchema.parse(await limited(element.evaluate(FRAME_PLACE)));
  await element.dispose();
  if (place.outer.w <= 0 || place.outer.h <= 0) return [];
  const at = { x: parent.x + place.x, y: parent.y + place.y };
  const whole = moved(place.outer, parent);
  const unreadable = [{ texts: [], filled: [], opaque: [], unread: [whole] }];
  if (!place.plain) return unreadable;
  try {
    const inside = await limited(readDocument(frame, at));
    return [inside, ...(await readFrames(frame.childFrames(), at))];
  } catch {
    return unreadable;
  }
}

async function readFrames(frames: readonly FrameHandle[], at: Point): Promise<ShownDocument[]> {
  return (await Promise.all(frames.map((frame) => readFrame(frame, at)))).flat();
}

/**
 * Everything a picture of the page can show, frames included. Throws when that is not certain: then
 * nothing is known about the picture.
 */
export async function collectShown(page: PageHandle): Promise<ShownDocument[]> {
  const top = { x: 0, y: 0 };
  const frames = page.mainFrame?.().childFrames() ?? [];
  const [main, inside] = await Promise.all([readDocument(page, top), readFrames(frames, top)]);
  return [main, ...inside];
}
