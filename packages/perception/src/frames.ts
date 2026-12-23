import type { FrameHandle, PageHandle } from "@desirepath/core";
import { FRAME_PROBE, FrameProbeSchema } from "./frameProbe.js";

/** Between a frame's selector and a selector inside it: what Playwright's frameLocator() builds. */
export const ENTER_FRAME = " >> internal:control=enter-frame >> ";

/** A frame that has not answered by then (busy ad, still loading) is left out. */
const FRAME_LIMIT_MS = 250;
const MAX_DEPTH = 3;
const MAX_CHILDREN = 20;

export type Placement = {
  /** Locator prefix that leads into the frame. */
  prefix: string;
  /** Where the frame's viewport starts, in main-page viewport coordinates. */
  x: number;
  y: number;
  /** The frame (or one around it) is outside its parent's viewport. */
  offscreen: boolean;
};

export type FrameDoc<T> = Placement & { value: T };

/**
 * Runs `visit` in every visible child frame, nested ones included, all in parallel and each with
 * its own time limit. Results come in frame-tree order; failing frames are skipped.
 */
export async function walkFrames<T>(
  page: PageHandle,
  visit: (frame: FrameHandle) => Promise<T>,
): Promise<FrameDoc<T>[]> {
  const top: Placement = { prefix: "", x: 0, y: 0, offscreen: false };
  const enter = async (
    frame: FrameHandle,
    parent: Placement,
    depth: number,
  ): Promise<FrameDoc<T>[]> => {
    const doc = await withinLimit(open(frame, parent, visit));
    if (!doc) return [];
    const children = depth < MAX_DEPTH ? frame.childFrames().slice(0, MAX_CHILDREN) : [];
    const nested = await Promise.all(children.map((child) => enter(child, doc, depth + 1)));
    return [doc, ...nested.flat()];
  };
  const frames = page.mainFrame?.().childFrames().slice(0, MAX_CHILDREN) ?? [];
  return (await Promise.all(frames.map((frame) => enter(frame, top, 1)))).flat();
}

async function open<T>(
  frame: FrameHandle,
  parent: Placement,
  visit: (frame: FrameHandle) => Promise<T>,
): Promise<FrameDoc<T> | undefined> {
  const element = await frame.frameElement();
  const probe = FrameProbeSchema.parse(await element.evaluate(FRAME_PROBE));
  await element.dispose();
  if (!probe) return undefined;
  return {
    prefix: `${parent.prefix}${probe.selector}${ENTER_FRAME}`,
    x: parent.x + probe.x,
    y: parent.y + probe.y,
    offscreen: parent.offscreen || probe.offscreen,
    value: await visit(frame),
  };
}

/** The work's result, or undefined when it fails or takes longer than the frame limit. */
function withinLimit<T>(work: Promise<T>): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), FRAME_LIMIT_MS);
    work.then(resolve, () => resolve(undefined)).finally(() => clearTimeout(timer));
  });
}
