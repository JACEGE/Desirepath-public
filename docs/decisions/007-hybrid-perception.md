# 007 - Hybrid perception: visual candidates next to DOM candidates

Status: accepted (2026-12-12). Extends 004 (rung 4), which only started from perception when the DOM was empty.

## Problem

On a MIXED page (normal DOM controls plus the decisive control where DOM perception cannot see it: cross-origin
iframe, `<canvas>`, closed shadow root, a div with a listener but no role/name, an image-only button) rungs 2-3 saw only
the DOM list and could confidently pick a wrong DOM element. Vision never fired: the DOM was not empty and the text
rungs did not answer "none".

## Design

1. **Blind-spot probe** (`perception/blindSpots.ts`, one `page.evaluate`, ~1-4 ms): viewport regions of `iframe/frame/
   embed/object`, `canvas`, custom elements (`x-foo`, may hide a closed shadow root) and "pointer roots" (cursor:pointer
   on an element whose parent is not, non-native tag; `onclick`/`tabindex` elements are already DOM candidates). A
   region that holds a DOM candidate's center is covered and dropped (a link list in a custom element, a pointer row
   around a button). What remains is a **blind region**.
2. **Gate** (`hybrid.mode`, default `auto`): the detector runs only when at least one blind region exists. Clean DOM pages
   pay the probe only. `always` runs the detector on every augmented state and adds every uncovered box (noisy, for
   measuring); `off` restores the 004 behaviour.
3. **Subtract + filter** (`vision/uncovered.ts`): a detector box is dropped when it is the DOM element (its center lies
   in a DOM candidate, >= 50 % of it lies inside one, or it wraps a DOM candidate's center: card/form around a control).
   In `auto` the remaining box must also be centered in a blind region, and the box that merely outlines its whole
   region around other boxes (an iframe background, >= 85 % of the region) is dropped. Tiny/huge/duplicate/glyph boxes were
   already removed by `boxesToCandidates`. At most `hybrid.maxExtras` (12) are added.
4. **Candidate list**: extras are ordinary vision candidates (`role unknown`, name `region <sig>`, `xy=cx,cy`,
   `source "vision"`) appended to the SAME list, so rungs 2-3 and the loop guard treat them like any candidate.
5. **Text rungs** (`vision/TextRungModel.ts`, replaces `DomOnlyModel`): see DOM candidates as before; visual ones are
   described by position, size and the nearest DOM text ("unlabeled clickable region at x=184,y=307 size 94x37 near text
   "Email""). The description exists only in the model's view; the stored candidate is untouched. Choosing a visual
   candidate answers "none" (escalate), and so does a choice below confidence 0.7 (`ESCALATE_BELOW`) while visual
   candidates exist: the cascade falls through to rung 4. No DOM candidates at all: "none" without a model call (as before).
6. **Rung 4** (`VisionDecisionModel`): on a mixed request the marked screenshot covers exactly the offered list, DOM and
   visual together (DOM marks keep role + name in the prompt, visual ones only the mark number), capped at 100 with the
   visual ones kept first. The frame is the one the observer captured; the detector does not run again.

## When it runs (one detector run per new state)

`StateObserver.observe` (decision loop) augments every observation; the loop is only reached for states replay could not
finish, so this is the "new state" case. `StateObserver.enrich` is also applied to the observation replay hands over
(replay's own observer never augments). The state fingerprint is computed BEFORE augmentation: it is the DOM
fingerprint, so a known DOM state is recognized without a detector (region signatures of a canvas flicker; the
whole-screenshot `frame` signature still tells the loop guard that a click did something).

## Replay

Visual edges are stored as in 004 (`role unknown`, `name region <sig>`, `xy=cx,cy`, `decidedBy vision`). Replay resolves
DOM edges with no detector. Before a stored edge with an `xy=` target the replayer calls `enrich` once (detector, ~0.4 s)
so `findCandidate` can match by xy or region signature. Run 2 of the mixed fixture: 0 model calls, 1 detector run (tests: Agent.hybrid.test.ts).

## Replay failure found live, and the fix (2026-12-12)

Live (Haiku + Jev + real UI-DETR): run 1 paid, run 2 was "OK" but not a replay (11 steps, 3 model calls, 8 graph
steps). Reproduced offline with the real detector (`Agent.hybrid.replay.real.test.ts`): run 1 detours through the
decoy "Continue" link before paying. Evidence from the trace:

- Every DOM-visible edge of the page is a self-loop (the fingerprint ignores fill values and the hidden notice); only the
  pay click leaves the state. The "Continue" notice shifts the iframe down 33 px, so the detector box learned for "Pay
  now" was `xy=182,340`, name `region jhgidoef`. Replay never clicks "Continue" (not a side-effect self-loop), so the
  clean page offers the same box at `xy=187,307`, name `region mdkgehoo` (box size and crop differ with the layout,
  so neither xy nor the 8x8 signature matches). `findCandidate` returned nothing: "missing".
- `Replayer.cannotFollow` only checked the FIRST step of a re-planned route against the failed set. The route was
  `fill, fill, pay` (planner attaches self-loop fills), so each round re-filled both inputs, hit "missing" again, and
  repeated until `maxReplans` (the 8 graph steps), then handed off to the cascade.

Fix: (1) `findCandidate`: when a stored `xy=` target matches neither locator, name nor normalized name, the single
visual candidate on the live page is the target (several are ambiguous: no match); replay still verifies the resulting
DOM state. (2) `Replayer`: a route containing ANY step that already failed this run hands off at once instead of
repeating the self-loops in front of it. Pure-DOM replay is unchanged and still never calls the detector.
Iframe load timing was not the cause (the detector ran on a loaded frame). Limit: with several visual candidates
a layout-shifted visual edge still hands off to the cascade.

## Measured (UI-DETR-1, CPU, 1280x720, warm)

Cost per augmented state: probe 1-4 ms on clean pages (detector skipped); detector + signatures ~330-400 ms when it runs
(first state of a process: ~700 ms with ONNX session creation). Extra candidates per fixture state:

| page           | DOM | auto | always |
| -------------- | --- | ---- | ------ |
| login          | 4   | +0   | +3     |
| login-modal    | 2   | +0   | +9     |
| form           | 5   | +0   | +8     |
| list-filter    | 14  | +0   | +12    |
| spa-tabs       | 7   | +0   | +2     |
| dead-end       | 3   | +0   | +2     |
| mixed-checkout | 3   | +1   | +5     |

`always` shows why the gate and blind-region filter exist: detected text, headings and containers are not clickable
controls. The one `auto` extra on mixed-checkout is the "Pay now" label inside the frame (clicking its center clicks the
button).

## Limits / open

- A confident wrong DOM pick (above 0.7) is still accepted; the text rungs only learn that a visual candidate exists.
- The probe misses blind controls in places it does not look: a listener on an element without cursor:pointer, an open
  light-DOM page region drawn by CSS background only. `always` is the escape hatch.
- Blind controls below the fold or off-viewport are not seen (viewport screenshot only).
- A pointer-root region the detector finds no box in yields no candidate (it could become one itself).
- Fingerprints ignore visual extras, so two states differing only inside a canvas/frame share a fingerprint on mixed
  pages; progress is detected through the frame signature and replay verifies DOM state only.
