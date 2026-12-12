# @desirepath/vision

Rung-4 fallback perception: screenshot -> UI element boxes -> numbered set-of-marks for a multimodal LLM.
Optional package: it is the only one depending on `onnxruntime-node` (native ONNX runtime, ~150 MB) and `sharp` (image codec), so the rest of desirepath installs without them.

## API

- `Detector` / `DetectedBox {x,y,w,h,confidence,label?}` - the seam; a better model only replaces `UiDetrModel.ts`.
- `UiDetrModel` - UI-DETR-1 (RF-DETR-Medium, MIT) via ONNX. Lazy session load; input size read from model metadata.
- `postprocess`, `preprocess`/`normalizeRgb` - pure helpers.
- `boxesToCandidates(boxes, {viewport, minSize=6, maxAreaFraction=0.6, dedupeIou=0.8})` - candidates `v0..` (reading order), `source: "vision"`, role `box.label ?? "unknown"`, `name: ""` (VisionPerceiver then fills the region signature), `actions: ["click"]`. Dedupes boxes with IoU > 0.8, drops boxes < 6 px or covering > 60% of the viewport.
- `markScreenshot(png, candidates, {scale})` -> `MarkedScreenshot` (marks are 1-based, in candidate order).
- `VisionPerceiver(detector)` implements `Perceiver`; `perceiveMarked()` also returns the marked screenshot. Candidates are named `region <8 letters>` (`regionSignature`/`nameRegions`: coarse visual fingerprint of the box), which the agent uses for state fingerprints and replay re-resolution, see docs/decisions/004-vision-rung.md.

## Locator format

`xy=<cx>,<cy>`: integer center of the box in viewport CSS pixels. The Executor clicks it with
`page.mouse.click(cx, cy)` (`parseXyLocator` from this package parses it). Screenshots are viewport-only
(`fullPage: false`); device-pixel-ratio is divided out in `VisionPerceiver`.

## Model

Export once (needs Python, `pip install rfdetr onnx`): see `scripts/export_onnx.py`. Place the result at
`~/.cache/desirepath/models/ui-detr-1-576.onnx` or set `DESIREPATH_UIDETR_MODEL`. ~0.45 s load, ~0.3 s/inference on CPU.

## Tests

Unit tests need no model. `UiDetrCanvas.test.ts` runs the real model on `fixtures/pages/canvas-editor.html` and skips itself when the ONNX file is absent. `UiDetrModel.slow.test.ts` (recall on the fixture screenshots) also runs whenever the ONNX file exists; both use `DESIREPATH_UIDETR_MODEL` or the default cache path.
Regenerate fixtures: `node packages/vision/scripts/gen-fixture-screenshots.mjs` (needs Playwright chromium).
