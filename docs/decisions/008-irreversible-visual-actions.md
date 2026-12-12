# 008 - Irreversible actions behind visual candidates

Status: accepted (2026-12-12); extended by 009 (OCR text as a second source, no more "only visual candidate" fallback, denials per run). Fixes a hole in the gate that 004 (vision) and 007 (hybrid perception) opened.

## Problem

The irreversible-action gate matched phrases ("pay now", "delete", "kaufen" ...) against `candidate.name`. A visual
candidate is named `region <signature>`, so a "Pay now" button inside an iframe or canvas passed the gate unasked, while
the same button in the DOM was denied by default. Seen live on mixed-checkout: no `confirm` callback was set and the agent
paid. On replay `findCandidate` made it worse: its "only visual candidate" fallback could click a different control than
the one learned.

## Design

1. **One gate** (`irreversibleGate.ts`): `gateClick` is used by `StepLoop`, and by `EdgeRunner`, which is also what the
   replayer and `RecoveryNavigator` run edges through. It asks `confirm` (denied when absent) when `clickRisk` finds
   a reason: a phrase in the candidate name, a phrase in the stored label of the target, or - fail closed - a visual click
   with no usable label (`visual control without a readable label`; usable = at least two letters/digits).
2. **Label**: the vision prompt now asks for the visible text of the control in `element` (a caption is copied exactly,
   else 2-5 words). `LlmDecisionModel` returns it as `DecisionResult.label` (trimmed, 60 chars) and `ActionResolver` stores
   it as the optional `label` of the action target of vision candidates (whitespace collapsed, max 60, in the zod schema).
   It is not part of `actionKey`/`transitionKey`, so re-learning the same edge updates the label. Old databases load
   unchanged (the field is optional). `confirm` receives the action, so a callback can read `target.label`.
3. **Replay**: the gate runs again with the stored label, so the same click asks `confirm` again, with no model call.
   - A stored visual click without a usable label (an old edge) is not clicked: `EdgeRunner` answers `unresolvable`, the
     replayer hands off to the cascade, the model looks at the live page and the gate then judges its new label.
   - `findCandidate` matches an edge whose label is irreversible only exactly (locator or region name). The digit-normalised
     match and the "only visual candidate" fallback are skipped; no match hands off instead of "missing". Harmless labels
     keep the fallback.
4. **Recovery**: `irreversibleStep` also counts a click whose name or label is an irreversible phrase, so recovery routes
   never replay it; a route step that is replayed still goes through the same gate.
5. **Side-effect monitor**: unchanged. The monitor listens to `page.on("request")`, which includes requests of child frames,
   also cross-origin ones. The fixture frame now sends a `POST /api/pay` to its own origin and the learned edge has
   `sideEffect: true` (test `Agent.hybrid.safety.test.ts`). Pay actions that use only `postMessage` or a WebSocket are
   not seen as POSTs.

## What this is not

The label is a model's reading of a screenshot. It can be wrong (a model that reads "Continue" on a pay button passes), and it
can be influenced by page content (text in the page that tells the model to call a control "Next"). The gate is a mitigation
for the common case, not a guarantee. Also not covered:

- a harmless-looking label on a control that does buy something (icon-only buttons, "Continue", "Next", "OK", "Yes");
- phrases outside the list or in other languages; the list is a heuristic;
- nearby DOM text is not used (it may belong to another control and would deny harmless clicks);
- a stored edge with a harmless label whose layout shifted still uses the only-visual-candidate fallback, so it may click
  another control (replay checks the resulting state, which cannot undo it);
- clicks inside a DOM page that the monitor cannot see as a side effect (postMessage, WebSocket, GET purchases).

Deployments that need a hard guarantee should keep `confirm` strict (ask a human) or restrict the agent to known origins.

## Tests

`Agent.hybrid.safety.test.ts` (real Chromium, scripted fakes): denied without `confirm` and nothing paid; unlabeled visual
click denied; with `confirm` it pays, the POST is flagged and replay asks again with 0 model calls; replay without
`confirm` is denied; an old unlabeled edge and a layout-shifted irreversible edge hand off; a harmless label keeps the
fallback. `canvas-editor` runs without `confirm` ("save icon" etc.). Unit tests: `irreversibleGate.test.ts`,
`replayTarget.test.ts`, `recoveryTargets.test.ts`. `liveDemo.ts` passes a `confirm` for mixed-checkout that allows only a
click labeled "pay".
