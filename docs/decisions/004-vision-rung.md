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
