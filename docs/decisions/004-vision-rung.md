# 004 - Rung 4 (vision, set-of-marks) in the agent cascade

Status: accepted (2026-12-12). Implements the "Addendum - vision model" of PLAN.md.

## Wiring

- `vision/FallbackPerceiver` (agent) wraps the DOM perceiver. DOM candidates win; when the DOM yields **no**
  candidate at all (canvas, remote desktop) the page is perceived visually: screenshot -> UI-DETR boxes ->
  candidates `v0..` with `source: "vision"`, locator `xy=cx,cy`. The observation, fingerprint, graph and replayer
  therefore work on vision candidates exactly like on DOM ones.
- `vision/VisionDecisionModel` is the cascade's `vision` rung (after ranker and llm). It reuses the frame the
  observer captured (one detector run per step) or, when DOM candidates existed but rungs 2-3 gave none/low
  confidence, takes a fresh capture. It hands marked screenshot + vision candidates to an `LlmDecisionModel`
  (`decidedBy: "vision"`, model `DESIREPATH_MODEL_VISION`, default `claude-haiku-5-5`). The chosen candidate
  travels in `DecisionResult.candidate` (new optional core field) because it is not in the DOM candidate list.
- `vision/DomOnlyModel` wraps rungs 2-3: they only see DOM candidates and answer "none" without a model call
  on a vision-only page.
- `withVisionRung` + `createDefaultDeps` assemble this (`deps.vision` is the shared `VisionSession`; `buildPerceiver`
  installs the fallback in both the step loop and the replayer).

## Optional and lazy

`@desirepath/vision` (onnxruntime-node, sharp) is loaded with a dynamic `import()` on first need; the ONNX session
is created on the first `detect()`. If the package or the model file is missing, `loadVisionPerceiver` logs one
warning (`vision (rung 4) disabled: ...`) and returns undefined: the observer returns the empty DOM result, the vision
rung answers "none", the run ends with "no actionable candidates left" instead of crashing.

## How a vision target is stored and re-resolved

Stored edge target: `{ role: "unknown", name: "region <8 letters>", locator: "xy=cx,cy" }`, `decidedBy: "vision"`.

- `xy` = integer CSS-pixel center of the detected box (viewport coordinates).
- `name` = **region signature**: 8x8 RGB thumbnail of the box in the screenshot, 3 bits per channel, sha256, 8 letters
  (letters only, because fingerprint normalization maps digits to `#`). It is the element's visual identity.
- The same signature is the candidate name in the **state fingerprint** (multiset of role|actions|name). A canvas page
  has no DOM text, so without it every state would hash equal; with it a selected swatch, a ticked save icon or a
  filled anchor produces a new state, and the loop/replay machinery (verify each step, re-plan, goal targets) works
  unchanged.
- Replay (rung 1, no model call): the replayer observes (DOM empty -> detector runs, ~0.4 s, **no LLM**) and
  `findCandidate` matches the live candidate first by `xy` locator + role, else by role + region name (the element
  moved but looks the same), else the edge is "missing" and control falls to the cascade. After the click the new
  state must equal `edge.to`, as for DOM edges.
- Why re-run the detector on replay instead of clicking the stored xy blindly: the state fingerprint needs the region
  signatures anyway, and verification needs the post-click state. Cost: one detector run per observed state (0.3-0.9 s
  CPU). A cheaper replay (signature of the stored box only, no detector) is possible later because the check
  "does the region at the stored xy still look like the stored signature" needs only a screenshot crop.

## Limits

- Region signatures are exact-pixel-ish: a changed animation/clock inside a detected box changes the state (same
  caveat as unstable DOM names). Colors are quantized to tolerate anti-aliasing only.
- Only clicks: `select` on vision targets is unsupported; `fill` clicks then types via the keyboard.
- Detector boxes can overlap (an element and its inner glyph); both are listed, either click lands the same.
- "Usable" DOM = at least one candidate. A page with a lone cookie-banner button plus a canvas never reaches
  vision through perception; it reaches it through rung 3 giving "none".

## Prompt, answer format, threshold (live-run fixes, 2026-12-12)

- The model answers the **mark number** printed on the screenshot (`LlmMarkSchema.mark`), never an id. The prompt
  lists `- mark 3 | actions: click` for vision candidates: no `v3` ids and no `region <sig>` names (live run 2: Haiku
  answered the region name and got "unknown candidate"). Code maps number -> candidate (`llm/markAnswer.ts`); numeric
  strings, `mark 3`, `#3`, candidate ids and region names (with or without `region `) resolve too; only truly unknown
  answers are rejected.
- Step history is part of the vision prompt (it always was via `req.history`). Vision steps are rendered by position
  (`clicked element at x=44,y=44 -> state changed`, new optional `HistoryEntry.at`) because their region signature
  means nothing to a model.
- `thresholds.vision` 0.5 -> 0.3. It is the last rung (falling through = the run fails), self-reported confidence on a
  marked screenshot is poorly calibrated (live run 1: 0.35 for the right control), and a wrong click is caught by the
  loop (no effect -> blocked, 3 stalled steps -> stop) and by replay verification. The prompt tells the model a best
  guess beats null.
- `markScreenshot` draws 16 px labels in the pixels the model receives: captures whose longest edge exceeds 1568
  (high DPR) are shrunk first, then marked, so labels are not shrunk with the page. A 1280x720 viewport is unchanged
  (tested).

## Marks only for what is offered; pixel effect check (live-run fix, 2026-12-12)

Live canvas-editor runs ended with `vision answer "1" matches no mark` after 2-4 good steps. Cause (reproduced offline
with a decoy box that sorts first): the marked screenshot drew ALL detected boxes, but the candidate list handed to the
model was filtered by the loop guard (blocked = no visible effect in this state; already-done fills) and capped by
`maxCandidates`. The model saw a box with number 1 on the image, answered 1, and `candidateForMark` rejected it because
that candidate was withheld.

- `VisionDecisionModel` now builds the image for exactly the offered candidates: when the offer differs from the frame,
  `VisionSession.remark` redraws marks on the SAME captured pixels (`VisionCapture.source = {png, scale}`) and numbers
  them 1..n over the offer, so image, prompt list and accepted answers always agree. The cached frame (the observer's) is
  not replaced. Cap `MAX_MARKS = 100` is applied before drawing.
- Checked with the real UI-DETR on canvas-editor.html: clicking swatches/tools/anchors/save changed the region signatures
  every time (selection rings and fills fall inside or move the detected boxes), so blocking was NOT caused by missed
  effects; the guard was working, the image just ignored it.
- Cheap extra safety: `VisionCapture.frame` is a 64x64 quantized whole-screenshot signature. `Observation.frame` carries
  it (not in the state fingerprint, pixels flicker), and `RunHistory.record` counts a changed frame as progress, so a
  click whose only effect lies outside every detected box (ring drawn outside, shape painted between boxes) is not
  blocked. Limit: a constantly animating page makes every step look like progress (no-effect blocking never fires; the
  step budget still bounds the run).

## Live canvas failures: the save icon was never missing from the detector (2026-12-12)

Symptoms: Haiku `no progress: 3 steps in a row had no visible effect`, Sonnet `the save button ... has no mark`.
Hypotheses checked offline with the REAL UI-DETR (scratch run: scripted model that clicks the right 5 boxes by position,
marked PNG and offered list dumped per step):

- (a) detector: NOT the cause. In all 6 states (start, red, rectangle tool, corner A, corner B/shape drawn, saved) the save
  icon is detected (box ~ 13,433 63x61) and the drawn rectangle, dashed frame and handles do not hide it. A position-
  perfect scripted model completes the task in 5 steps, also after a premature save click and after clicking a handle early.
- (c) region-signature collisions / candidate dedupe: none; ids are re-assigned per capture but the offered set and the
  frame always come from the same capture.
- (b) the block IS what removed the save icon in the failing runs, but correctly: the model clicked save BEFORE the shape
  existed ("no visible change" -> blocked in that state), then saw no save mark and answered `none`. The real root cause
  is the model's state tracking (3 live runs with per-call dumps, scratchpad `canvas-debug/h*-N.png`):
  1. History only said `clicked element at x=43,y=44 -> state changed`, so after the mark numbers shifted the model
     re-clicked the red swatch (and blue/red alternately) up to 15 times, believing it had not been done.
  2. It took one click on a corner handle for the finished rectangle ("The red rectangle is already drawn") and went
     straight to save; the vanished save mark then read as "save is not among the marked boxes" -> `none`.
  3. The fixture painted anchors as picked by INDEX (`i < corners.length`), so clicking corner B lit up corner A. Fixed
     to `state.corners.includes(i)`.
  4. Each handle was marked twice (handle box + the dot inside it); the two labels overlapped and hid each other.

Fixes (all with tests):

- The mark answer has an `element` field (2-5 words, "red color swatch"). `DecisionResult.label` -> `HistoryEntry.label`
  -> history line `clicked "red color swatch" at x=44,y=44 -> state changed`: the model keeps its own memory of what each
  position was. (Live run with this change alone: clicks went red, rectangle tool, frame (no effect), B, save, i.e. no
  more red loops.)
- `boxesToCandidates` drops a glyph box nested (>= 90 % inside) in a larger box when it is >= 25 % of its area (the dot
  in a handle, the icon in a button); a field with a tiny clear icon and the big frame that only partly overlaps a handle
  are kept. The real-model canvas test asserts no mark is stacked in another.
- `VISION_SYSTEM`: already-selected controls (thick outline) are done; shapes need two points; a mark that vanished had
  no effect and an earlier step is missing, so pick the next unfinished step instead of `none`. Prompt text is only
  assertable offline, its effect was NOT verified live (the three allowed live runs were used before this last edit).
- Block key = `state.hash | locator | status signature | frame signature`: a click that only changes pixels outside
  every detected box (e.g. a drawn shape) re-opens earlier no-effect blocks. Before, a block could outlive a frame change.
  Cost: an animating page never matches an old block (the stall counter still bounds the run).
- Tests: `UiDetrModel.slow.test.ts` was skipped unless `DESIREPATH_SLOW=1`; it now runs whenever the model file exists
  (`DESIREPATH_UIDETR_MODEL` or the default cache path), like `UiDetrCanvas.test.ts`, which already ran (9-11 boxes
  in 0.4-1 s).

Open: with Haiku the task did not complete live (best: 5 steps, then `none` after the premature save click, before the
prompt change on two points/vanished marks). Not re-run with Sonnet or replay.
