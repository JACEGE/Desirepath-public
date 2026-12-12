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

## OCR (text of visual candidates)

`TextReader` (`ocr/TextReader.ts`) reads the text inside boxes of a screenshot; `PpOcrReader` implements it with the PP-OCRv5 latin recognizer (PaddleOCR, Apache-2.0; English, German and other Latin-script languages) on the same `onnxruntime-node`. No text detector: a box is one control, so each is trimmed to its ink (`tightTextBox`), scaled to 48 px height, batched and decoded greedily (CTC) with a mean confidence. Output is `sanitizeText`-ed (markup characters dropped, 60 chars max) because it is untrusted page content. The agent uses it as described in docs/decisions/009-ocr-visual-text.md.

Download once (pinned revision, sha256 verified, ~7.9 MB): `node packages/vision/scripts/download-ocr-model.mjs` -> `~/.cache/desirepath/models/ppocrv5-latin-rec.onnx` + `ppocrv5-latin-dict.txt` (override: `DESIREPATH_OCR_MODEL`, `DESIREPATH_OCR_DICT`). Without the files the agent logs one warning and runs without OCR.

## Tests

Unit tests need no model. `UiDetrCanvas.test.ts` runs the real model on `fixtures/pages/canvas-editor.html` and skips itself when the ONNX file is absent. `UiDetrModel.slow.test.ts` (recall on the fixture screenshots) also runs whenever the ONNX file exists; both use `DESIREPATH_UIDETR_MODEL` or the default cache path. `ocr/PpOcrReader.test.ts` renders English and German buttons in Chromium and reads them with the real model (skipped when the OCR files are absent).
Regenerate fixtures: `node packages/vision/scripts/gen-fixture-screenshots.mjs` (needs Playwright chromium).
