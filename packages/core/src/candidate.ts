import { z } from "zod";

export const CandidateActionSchema = z.enum(["click", "fill", "select"]);
export type CandidateAction = z.infer<typeof CandidateActionSchema>;

export const BoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().nonnegative(),
  h: z.number().nonnegative(),
});
export type Box = z.infer<typeof BoxSchema>;

export const CandidateSourceSchema = z.enum(["dom", "vision"]);

/**
 * Observable state of an element. Never carries a value (passwords!), only booleans:
 * `filled` = text field is non-empty, `hasSelection` = a select has a chosen option.
 */
export const CandidateStatusSchema = z.object({
  filled: z.boolean().optional(),
  checked: z.boolean().optional(),
  disabled: z.boolean().optional(),
  expanded: z.boolean().optional(),
  hasSelection: z.boolean().optional(),
});
export type CandidateStatus = z.infer<typeof CandidateStatusSchema>;

/** An interactable element the agent could act on. */
export const CandidateSchema = z.object({
  id: z.string().min(1),
  role: z.string(),
  name: z.string(),
  actions: z.array(CandidateActionSchema).min(1),
  box: BoxSchema,
  source: CandidateSourceSchema,
  /** Prefers role+name (getByRole) over XPath. */
  locator: z.string().min(1),
  /** Field/element state; not part of the state fingerprint. */
  status: CandidateStatusSchema.optional(),
  /**
   * Only for elements whose role+name repeats (8x "Add to cart"): text of their card/row, max 80
   * chars, element name removed. For prompts only; never in the fingerprint or the stored target.
   * Static page text, never input values.
   */
  context: z.string().optional(),
});
export type Candidate = z.infer<typeof CandidateSchema>;

/** The part of a candidate that is persisted in the graph. */
export const ActionTargetSchema = CandidateSchema.pick({
  role: true,
  name: true,
  locator: true,
}).extend({
  /**
   * Visual targets only: the vision model's reading of the control ("pay button", "save icon"),
   * max 60 chars. Lets the irreversible-action gate judge a control that has no DOM name, also on
   * replay. A model's reading: can be wrong or steered by page content. Absent on older edges.
   */
  label: z.string().max(60).optional(),
});
export type ActionTarget = z.infer<typeof ActionTargetSchema>;
