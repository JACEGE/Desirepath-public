import {
  BoxSchema,
  CandidateActionSchema,
  CandidateStatusSchema,
  FormInfoSchema,
  LandmarkSchema,
  NameSourceSchema,
  RowSchema,
  SelectOptionsSchema,
} from "@desirepath/core";
import { z } from "zod";

/** Attribute set on every perceived element so the executor can resolve a candidate id. */
export const ID_ATTRIBUTE = "data-desirepath-id";

/** Shape returned by the in-page script, validated before use. */
export const RawCandidateSchema = z.object({
  id: z.string().min(1),
  role: z.string(),
  name: z.string(),
  actions: z.array(CandidateActionSchema).min(1),
  box: BoxSchema,
  nth: z.number().int().nonnegative(),
  count: z.number().int().nonnegative(),
  xpath: z.string().min(1),
  status: CandidateStatusSchema.optional(),
  format: z.string().optional(),
  options: SelectOptionsSchema.optional(),
  secret: z.literal(true).optional(),
  context: z.string().optional(),
  row: RowSchema.optional(),
  landmark: LandmarkSchema.optional(),
  form: FormInfoSchema.optional(),
  /** What to call an element without an accessible name. */
  derived: z.object({ text: z.string(), from: NameSourceSchema }).optional(),
  /** The document body of a rich text editor. */
  editor: z.boolean().optional(),
});
export type RawCandidate = z.infer<typeof RawCandidateSchema>;
export const RawCandidatesSchema = z.array(RawCandidateSchema);
