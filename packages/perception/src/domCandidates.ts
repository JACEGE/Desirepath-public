import { type Candidate, CandidateSchema } from "@desirepath/core";
import type { Placement } from "./frames.js";
import { locatorFor } from "./locatorFor.js";
import type { RawCandidate } from "./rawCandidate.js";

/** One candidate from a raw record of the document at `place`, in main-page coordinates. */
export function toCandidate(raw: RawCandidate, place: Placement): Candidate {
  return CandidateSchema.parse({
    id: raw.id,
    role: raw.role,
    // The locator keeps the real (empty) name; the model still needs something to call the element.
    name: raw.name || (raw.editor ? "Rich text editor" : (raw.derived?.text ?? "")),
    nameFrom: raw.derived?.from,
    actions: raw.actions,
    box: { ...raw.box, x: raw.box.x + place.x, y: raw.box.y + place.y },
    source: "dom",
    locator: place.prefix + locatorFor(raw),
    status: place.offscreen ? { ...raw.status, offscreen: true } : raw.status,
    format: raw.format,
    options: raw.options,
    secret: raw.secret,
    context: raw.context,
    row: raw.row,
    landmark: raw.landmark,
    form: raw.form,
  });
}
