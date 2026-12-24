# 015 - A replay proves its goal, too

Status: accepted (2026-12-24). Extends the replay section of 011; the database stays as it is.

## Problem

A replay said "goal reached" on a page where two of eleven steps had not been done (nested-workspace: accept the terms,
publish). Those steps were clicks on controls that only pixels show. Such a click changes neither the controls nor the
text the DOM knows, so its edge was a self-loop without a side effect and loop erasure dropped it from the route. The
words stored as proof spoke of the parts before it and were all there.

## Decisions

1. **What had an effect stays in the route.** A step that leaves the state as it is counts as a side effect when the
   text, the state of a control or the pixels are different afterwards (`leftMark` in `pageChange.ts`).
2. **Replay looks for that effect again.** A click recorded for what it changed in place has to change something (or send
   something, or find its box ticked) within 2 s. Otherwise replay stops there, and the planner is told that this step changed nothing.
3. **The end of a route is weighed** (`done/replayProof.ts`). The caller's `isDone` decides where there is one. Otherwise:

| the route                                                                        | what proves it                                                                                       |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| has stored words of the page, no pixel controls on its way                       | those words, no request                                                                              |
| has no stored words, or passes a state in which a pixel control was ever clicked | `PartChecker` with the replayed steps, the page and what OCR reads on it now: every part 0.7 or more |
| the same without a `PartChecker`                                                 | something new on the page since the start; never enough with pixel controls                          |

Anything else hands over to the planner, and so does a check that fails. 4. **A route that was followed to its end without proving the goal is forgotten**, even if the run fails. It is stored again when
the planner confirms the goal in the same run. A failed check forgets nothing.

Old databases hold routes that lack such clicks. The clicks themselves are still in the graph, which is why "ever clicked"
counts and not "part of the route".

## Trade-offs

- A replayed click on a pixel control needs a second look of the detector, for its effect. So does a click on a listed
  button that changed something in place, on a page with drawings, frames or closed components.
- A step whose effect was only a ticking clock when it was learned may stop a replay once; the route is stored without it
  when that run succeeds.
