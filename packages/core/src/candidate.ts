import { z } from "zod";

export const CandidateActionSchema = z.enum(["click", "fill", "select", "press"]);
export type CandidateAction = z.infer<typeof CandidateActionSchema>;

export const BoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().nonnegative(),
  h: z.number().nonnegative(),
});
export type Box = z.infer<typeof BoxSchema>;

/**
 * Text a local OCR read inside a visual (detector) candidate's box, 0..1 mean character probability.
 * Untrusted page content: sanitized and capped, only ever shown to a model inside the <page> data section.
 */
export const VisibleTextSchema = z.object({
  text: z.string().max(60),
  confidence: z.number().min(0).max(1),
});
export type VisibleText = z.infer<typeof VisibleTextSchema>;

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
  /** A tab or option that is the chosen one, a button that stays pressed. */
  selected: z.boolean().optional(),
  /**
   * The element is in the document but not in the viewport (or clipped by a scroll container).
   * Whether it can be reached is only known after scrolling it into view, at action time. Changes
   * with every scroll, so it is never part of the field-state signature or shown to a model.
   */
  offscreen: z.boolean().optional(),
});
export type CandidateStatus = z.infer<typeof CandidateStatusSchema>;

/** Landmark region an element sits in (`dialog` = also any other layer fixed over the page); used to keep navigation elements in a trimmed list. */
export const LandmarkSchema = z.enum([
  "dialog",
  "navigation",
  "banner",
  "search",
  "main",
  "form",
  "other",
]);
export type Landmark = z.infer<typeof LandmarkSchema>;

/**
 * Text fields only: the controls that submit the field's form, by accessible name (max 5, an empty
 * string = a submit control without a readable name). Pressing Enter in the field runs the form's
 * submit, so the irreversible-action gate reads these names. Absent outside a <form>.
 */
export const FormInfoSchema = z.object({ submits: z.array(z.string().max(80)).max(5) });
export type FormInfo = z.infer<typeof FormInfoSchema>;

/**
 * Native selects only: what is chosen now and what else there is. Page content, and what is chosen may be a
 * variable's value: masked before a model sees it (see StateObserver). Not in the fingerprint.
 */
export const SelectOptionsSchema = z.object({
  /** `value` is the page's own code for it ("DE" for "Germany"); never shown. */
  chosen: z.object({ text: z.string(), value: z.string() }).optional(),
  offered: z.array(z.string()),
  /** Options left out of `offered`. */
  more: z.number().int().nonnegative(),
  /** Options the page shows but does not offer now. */
  unavailable: z.array(z.string()).optional(),
});
export type SelectOptions = z.infer<typeof SelectOptionsSchema>;

/**
 * How an element the browser knows no name for got one: the text next to it, the name the page's code
 * uses, or what a select shows now. No role+name selector finds it by such a name.
 */
export const NameSourceSchema = z.enum(["text", "attribute", "choice"]);

export const RowSchema = z.object({ text: z.string(), nth: z.number().int().nonnegative() });
export type Row = z.infer<typeof RowSchema>;

export const RowHashSchema = z.object({
  read: z.string().optional(),
  unnumbered: z.string().optional(),
});
export type RowHash = z.infer<typeof RowHashSchema>;

/** An interactable element the agent could act on. */
export const CandidateSchema = z.object({
  id: z.string().min(1),
  role: z.string(),
  name: z.string(),
  /** Only when `name` is derived: not in the fingerprint, and not enough to find the element again. */
  nameFrom: NameSourceSchema.optional(),
  actions: z.array(CandidateActionSchema).min(1),
  box: BoxSchema,
  source: CandidateSourceSchema,
  /** Prefers role+name (getByRole) over XPath. */
  locator: z.string().min(1),
  /** Field/element state; not part of the state fingerprint. */
  status: CandidateStatusSchema.optional(),
  /** Native fields that only take one format: that format ("YYYY-MM-DD"). For prompts only. */
  format: z.string().max(120).optional(),
  options: SelectOptionsSchema.optional(),
  /** A password field. */
  secret: z.literal(true).optional(),
  /**
   * Only for elements whose role+name repeats (8x "Add to cart"): text of their card/row, max 80
   * chars, element name removed. For prompts only; never in the fingerprint or the stored target.
   * Static page text, never input values.
   */
  context: z.string().optional(),
  row: RowSchema.optional(),
  rowHash: RowHashSchema.optional(),
  /** Nearest landmark region; only for ranking what to show on large pages, never in the fingerprint. */
  landmark: LandmarkSchema.optional(),
  /** Text fields in a <form>: the form's submit controls (see FormInfoSchema). Never in the fingerprint. */
  form: FormInfoSchema.optional(),
  /** Visual candidates only, and only when OCR is available and found text. Not in the fingerprint or the stored target's identity. */
  visibleText: VisibleTextSchema.optional(),
});
export type Candidate = z.infer<typeof CandidateSchema>;

/** The part of a candidate that is persisted in the graph. */
export const ActionTargetSchema = CandidateSchema.pick({
  role: true,
  name: true,
  locator: true,
  rowHash: true,
}).extend({
  /**
   * Visual targets only: the vision model's reading of the control ("pay button", "save icon"),
   * max 60 chars. Lets the irreversible-action gate judge a control that has no DOM name, also on
   * replay. A model's reading: can be wrong or steered by page content. Absent on older edges.
   */
  label: z.string().max(60).optional(),
  /**
   * Visual targets only: what the local OCR read in the control's box when it was learned. Second,
   * model-independent identity of the control: the gate reads it, and replay accepts a moved box only
   * when the live text matches. Absent when OCR was off or found no text.
   */
  visibleText: z.string().max(60).optional(),
});
export type ActionTarget = z.infer<typeof ActionTargetSchema>;
