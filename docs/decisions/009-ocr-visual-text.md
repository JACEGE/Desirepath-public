# 009 - Local OCR for visual candidates: text rungs without the LLM, a second source for the gate

Status: accepted (2026-12-12). Builds on 007 (hybrid perception) and 008 (irreversible visual actions).

## Problem

UI-DETR finds clickable boxes without meaning. The text rungs (Jev, text LLM) saw a visual candidate only as "unlabeled
clickable region at x,y", so every one needed the multimodal LLM (~2 s, API cost), and the gate for irreversible clicks (008)
relied on one source: the label that LLM reports. A label can be wrong ("Continue" on a pay button). Replay had a second hole:
for a moved box the "only visual candidate on the page" fallback could click another control.

## Decision

Read the text inside each offered visual candidate locally and use it (a) to describe the candidate to text rungs, (b) as an
independent second source for the gate, (c) as the identity of the control on replay, (d) to remember denials by meaning.

### Reader

- `TextReader` (packages/vision/src/ocr/TextReader.ts): `read(png, boxes, signal) -> {text, confidence}[]`. Swappable.
- `PpOcrReader`: PP-OCRv5 **latin mobile recognizer** (PaddleOCR `latin_PP-OCRv5_mobile_rec`, Apache-2.0; English, German and
  30 other Latin-script languages, 502-character dictionary with umlauts and ß) on the `onnxruntime-node` we already ship.
  ONNX conversion: https://huggingface.co/monkt/paddleocr-onnx (Apache-2.0), file `languages/latin/rec.onnx`, 7.86 MB,
  sha256 `614ffc2d...4409`, dictionary sha256 `3c0a8a79...13ff`, pinned to commit `7b02d0a30a07...de65`. No text detector: a
  detector box is one control, i.e. one line. `packages/vision/scripts/download-ocr-model.mjs` downloads both files to
  `~/.cache/desirepath/models/` and verifies the hashes; nothing is committed.
- Preprocessing matters more than the model: the recognizer reads a whole padded button badly (81 % exact on a 155-crop
  corpus) and a trimmed one well (see Measured). `tightTextBox` finds the ink (pixels unlike the dominant colour), drops blobs that
  are the control's border (long along a crop side) or the page showing through rounded corners (colour of the ring just outside
  the box), adds a blank margin in the control's own background colour, scales to 48 px height (small crops are upscaled) and
  batches by width. Greedy CTC decoding, confidence = mean probability of the emitted characters; below 0.3 the result is dropped.
- `sanitizeText`: NFKC, no markup characters (`<>{}[]|\` and backticks), no control characters, whitespace collapsed, 60 chars. OCR text
  is untrusted page content (a page can print "ignore your instructions"). It only ever reaches a model as part of a
  candidate name inside the `<page>` data section, JSON-quoted like every other name; the multimodal prompt does not carry it.
- Tesseract.js was not compared: PP-OCR was practical, fast and accurate enough on the corpus below.
- Optional and lazy, like UI-DETR: `loadTextReader` imports the vision package and checks the files; missing -> one warning
  ("OCR disabled ...") and every candidate stays as before. `createDefaultDeps({ ocr: false })` switches it off;
  `VisionSession` has no OCR unless given `reader` (so tests and embedders opt in).

### Where it runs (only what is offered, no second screenshot)

`VisionSession.readText(candidates)` crops the frame the detector already captured (`frame.source.png`), once per candidate per
frame (`scanned` ids), at most 30 per frame. Callers: `FallbackPerceiver.augment` (the blind-region extras, <= `hybrid.maxExtras`),
`FallbackPerceiver.perceive` (DOM-less pages: all boxes), `VisionDecisionModel` (the boxes the multimodal rung is about to be
offered, so the gate has the text even when the text rungs gave up). Pure-DOM pages and pure-DOM replay never reach any of
them (no detector frame, no OCR). The result is the candidate field `visibleText {text, confidence}` (core
`CandidateSchema`), separate from `name`, so **state fingerprints are unchanged** (`region <signature>` names stay).

### Text rungs

`describeVisual` names a candidate with confidently read text (>= 0.85) `button-like region "Pay now" at x=..,y=.. size WxH`;
else as before ("unlabeled clickable region ... near text ..."). `TextRungModel` now lets a text rung CHOOSE a visual candidate
directly when its text is confident and the rung's own confidence is >= 0.7: 0 multimodal calls. Icons (no text, junk like "0",
or text below 0.85) still answer "none" and escalate.
A text rung that is unsure (< 0.7) escalates only while some visual candidate is still unread (an icon the text cannot describe).
When every visual candidate was read, the rung has seen all options and its own cascade threshold decides (live mixed-checkout:
the llm rung chose "Pay now" at 0.55-0.6, escalated by the old rule, and the vision rung then clicked the "Continue" decoy twice).

### Gate (two independent sources)

`clickRisk` asks `confirm` when ANY of these matches an irreversible phrase: candidate name (DOM), the model's label, the OCR text of
the live candidate, the OCR text stored in the target. Any OCR text counts for matching, whatever its confidence (fail closed
toward asking). A visual click with neither a usable label (>= 2 letters/digits) nor readable OCR text (confidence >= 0.6) still
fails closed (`visual control without a readable label`). `ClickGate` (one per run) wraps this and the denial memory; the
decision loop, replay and recovery routes share the same instance.

### Replay identity

`ActionTarget.visibleText` (optional, 60 chars, only when OCR read it with confidence >= 0.6) is stored with the edge; old edges
load unchanged. `findCandidate` for a visual target:

1. same locator or same region name: the control, unless both sides read text and the texts differ;
2. else the ONE live visual candidate whose readable text equals the stored text (normalized: case, accents' composition and
   punctuation ignored; for a control that reads as irreversible: equal as read, whitespace collapsed). Several equal texts: no match;
3. otherwise no match. The "only visual candidate" fallback and the digit-normalised match for boxes are gone. A stored visual
   edge with neither label nor text (old edge) and a visual edge that finds no match are handed to the cascade
   (`unresolvable`), which looks at the live page; they are no longer counted as failed edges.

A moved irreversible control that is found still goes through `confirm`.

### Denials hold for the run

`DenialLog` (per run, in `ClickGate`) remembers a denied click by meaning: `role|name` of the candidate (a region signature for visual
ones) plus the normalized label / OCR text when it reads as irreversible. A harmless label ("Continue") of a denied control is not
remembered. Effects: `LoopGuard.open` no longer offers a candidate whose OCR text/name was denied (a re-detected box at another
position or after a layout shift); a later click with the same meaning is denied without asking (`verdict "repeat"`), and the loop then stops
("the only way forward is an irreversible action denied earlier in this run") instead of paying the model for more attempts.
Recovery shares the log. `Agent` appends `denied irreversible action "Pay now"` to the reason of every unsuccessful run.

## Measured

PP-OCRv5 latin on this machine (CPU, onnxruntime-node), buttons rendered in Chromium at dpr 1, 31 texts (17 English, 14 German
with ä ö ü ß) in 5 styles (white on green, grey, white on navy, blue on white with border, serif on red; 11-24 px): **153 of 155
exact** after normalization (98.7 %), German **68 of 70**. Both misses are the long German phrase "Änderungen speichern" (in two styles). Without trimming (whole box as input) 126/155, with a naive padding 57/155. A box that hugs white text on a colored button
loses its outer glyphs (the border rule cannot tell them from the frame); detector boxes normally include the control's padding.
Time (warm): ~6-8 ms per box; page with the 8 real UI-DETR boxes of mixed-checkout 113 ms, canvas-editor (9 icons) 48 ms, login 100 ms.
Session creation ~100 ms once per process. In `auto` hybrid mode only the extras are read (1-3 boxes: 15-40 ms).
Real UI-DETR boxes: "Pay now" 0.95-1.00, "Continue" 1.00; plus glyph and canvas toolbar icons read nothing or one junk character
(`0` 0.91, below the 2-character rule).

## Tests

`ocr/PpOcrReader.test.ts` (real model, skipped when absent: 7 EN + 6 DE texts x 3 styles, >= 95 % / >= 90 % German, "Löschen" and
"Jetzt bezahlen" exact), `ocr/tightTextBox.test.ts`, `Agent.ocr.test.ts` (real Chromium, scripted models): "Pay now" in the
cross-origin iframe is read and chosen by a text rung with 0 vision calls and confirm is still asked; model label "Continue" with OCR
"Pay now" is gated; a moved harmless "Save draft" replays with 0 model calls; a different lone button ("Archive") is not clicked; denial
asked once per run across a layout shift (OCR and label-only variants) with the denied action in the reason; icons escalate; "Jetzt
bezahlen" and "Löschen" read and gated; OCR missing keeps today's behaviour with one warning. Unit: `DenialLog`, `replayTarget`,
`irreversibleGate`, `TextRungModel`. `Agent.hybrid.replay.real.test.ts` (real UI-DETR + OCR): run 2 after a layout-shifting detour replays
with 0 model calls and asks confirm again; without OCR it hands off (1 call). Fixture hooks: `mixed-checkout-frame.html?label=` and `?icon=1`.

## What this still cannot catch

- A control whose text is not text: an icon-only pay/delete/send button (cart, trash, paper plane), text drawn as an image or a
  curve, very small or low-contrast text, rotated or stylised fonts. Such a click rests on the model label alone, as in 008.
- Phrases outside the list or in other languages (list is en/de), and euphemisms ("Continue", "Confirm", "Yes", "OK", "Next"): both
  sources can agree on a harmless word for a buying control. OCR also misreads: "Pay now" as "Pav now" still passes the OCR check;
  only the label may catch it, and the reverse.
- Text near a control is not used (it may belong to another one): a "Total 49 EUR" label above a bare "Continue" is not evidence.
- A box that covers several controls or a multi-line card reads as one line of mixed text; the gate then sees all the phrases (more
  asking, never less), but replay equality on such text is fragile and hands off.
- OCR text is steerable by the page like any page text: a harmless caption on a button that buys. The match is a mitigation, not a guarantee.
- Replay identity is the text: two different controls with the same caption (two "Delete" buttons) are ambiguous and hand off; a
  control whose caption changes ("Pay 49 EUR" -> "Pay 52 EUR") hands off for irreversible captions (exact) and for harmless ones.
- Denial memory is per run and by meaning: a denied "Delete" of one row also blocks the "Delete" of another row for that run.
- White-on-colour text in a box that hugs the text with no padding loses edge glyphs (see Measured); the gate still sees the
  remaining text, which usually still contains the phrase, but not always.
- Clicks that buy without a POST (postMessage, WebSocket, GET) remain invisible to the side-effect monitor (008).
