# 005 - Block keys include form contents; candidate context

Status: accepted (2026-12-12).

## No-effect blocks are relative to the form contents

`StepLoop` blocks a candidate that had no visible effect so it is not offered again. The key was
`state.hash | locator`. On login.html a click on "Sign in" with empty fields only shows a `role=alert` (no fingerprint
or status change), so Sign in was blocked in that state forever; filling the fields changes field _status_ but not the
fingerprint, so it stayed blocked ("no decision ... the next logical action (submit) has no listed candidate").
Confirmed offline (scripted model: Sign in, Email, Password, Sign in -> `no decision` before, success after).

Fix: the key is `state.hash | locator | statusSignature(observation)` (the same field-state signature `RunHistory` uses
for "progress"). Any fill/check/select changes it and so re-opens every block of that state: "this did nothing GIVEN the
current form contents". Replay has no block set, so it is unaffected.

Alert text appearing is deliberately NOT counted as an effect: an invalid submit is exactly a step that did nothing, the
stall counter (3 in a row) must still end a loop of rejected submits, and the model learns it from the history line
"-> no visible change". Cheap alert detection would also need a new perception probe for no gain.

## `Candidate.context` for repeated names

Elements whose role+name occurs more than once (8x "Add to cart") get `context`: text of the nearest
`li/tr/article/row/listitem/fieldset/section` minus the element's name, <= 80 chars, static text only (inputs/selects/
textareas are skipped, so no values). It is shown in the LLM prompt (`| in: "Wireless Mouse $25"`) and the Jev
description. Cost: one `closest()` + text walk per repeated element in the same `page.evaluate`.

Known gap, closed by 017: the stored target is still `role=button[name="Add to cart"s] >> nth=3` (DOM order) and the state
fingerprint ignores order, so if the list is reordered between record and replay, replay clicks the wrong product and
verification (next state == `edge.to`) cannot tell. Fixing it needs the context in the stored target (e.g. a
`:has-text` scoped locator) and a mismatch check in `findCandidate`; left for later because it changes the persisted
format.

## Blocking dialogs and the llm threshold (live-run fix, 2026-12-12)

login-modal.html "log in": the first screen only offers the cookie-consent buttons. The ranker preferred none and the
LLM answered 0.35 (< 0.5): it found the dismiss button a plausible but not goal-directed step. Two changes:

- `DECIDE_SYSTEM` and `VISION_SYSTEM` share `DIALOG_GUIDANCE`: dismissing/accepting a blocking dialog is valid progress
  (pick the closing button instead of null), and "confidence" is defined as "how likely the step moves toward the goal",
  with necessary intermediate steps at 0.8+. Prompt text can only be asserted offline (`prompts.test.ts`), not its effect.
- `thresholds.llm` 0.5 -> 0.4. Self-reported confidence is poorly calibrated (the vision rung already runs at 0.3); the
  prompt fix should lift these answers, 0.4 covers the residue. Cost of a wrong pick at 0.4-0.5 is one wasted step: the
  loop blocks a no-effect candidate and stops after 3 stalled steps, so the lower bar is cheap. Not lowered further,
  because below 0.4 the model is genuinely guessing among unrelated elements and failing fast is more useful.
