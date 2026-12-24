import type { PartChecker } from "@desirepath/core";
import { shownPage } from "../planRequest.js";
import { maskDeep } from "../privacy/maskDeep.js";
import type { Replayed } from "../Replayer.js";
import { RunHistory } from "../RunHistory.js";
import type { ValueMask } from "../script/ValueMask.js";
import type { Observation } from "../StateObserver.js";
import { textOf } from "../vision/visibleText.js";
import { cutTask } from "./cutTask.js";
import { listedValues } from "./order.js";
import { allSettled } from "./partDoubts.js";
import { partProofs } from "./partProofs.js";
import type { Shown } from "./shown.js";

/** The page in words, what OCR read in controls that only pixels show included. */
export function shownInWords(mask: ValueMask, observation: Observation) {
  const page = shownPage(observation);
  const drawn = observation.candidates.flatMap((c) =>
    c.source === "vision" ? (textOf(c) ?? []) : [],
  );
  return maskDeep(mask, {
    page: { ...page, text: [page.text, ...drawn].join(" • ") },
    candidates: observation.candidates.filter((c) => c.source === "dom"),
  });
}

/** Holds the replayed steps and the page they led to against every part of the task. */
export async function showsAllParts(
  replayed: Replayed,
  known: { checker: PartChecker; mask: ValueMask; task: string; start: Shown | undefined },
  signal: AbortSignal,
): Promise<boolean> {
  const { checker, mask, task, start } = known;
  const now = shownInWords(mask, await replayed.look());
  const steps = maskDeep(mask, RunHistory.ofReplay(replayed.steps).all());
  const proofs = partProofs({ now, start, steps });
  const request = { task, parts: cutTask(task), steps, ...now, proofs };
  const findings = await checker.check(request, signal);
  const inOrder = replayed.evidence.some((quote) => listedValues(quote).length > 1);
  return allSettled(task, findings, inOrder);
}
