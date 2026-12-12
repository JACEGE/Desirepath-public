# 001 – Reachability: elementFromPoint, not Annotated Page Content

Status: accepted (2026-12-11). Settles open question 1. The "inside the current viewport" rule was replaced by whole-page candidates in 010.

**Finding.** `Page.getAnnotatedPageContent` (experimental CDP command, param `includeActionableInformation`) is reachable via plain Playwright `newCDPSession` with no extension and no flags. Verified on Playwright Chromium 160 and Google Chrome 145 (older versions untested). Returns a base64 protobuf (`common_quality_data.proto`); `commonAncestorDomNodeId` is a BackendNodeId resolvable with `DOM.describeNode`. Stagehand calls it directly too and treats -32601 as "browser too old".

**But:** it has no occlusion flag. Form controls under a full-viewport modal were still reported with full visible boxes and CLICKABLE_CONTROL. Only `documentScopedZOrder` hints at stacking (heuristic, unvalidated). Non-rendered nodes are omitted; canvas/SVG not included.

**Decision.** M1 uses one `page.evaluate` with style/geometry checks + `document.elementFromPoint` at the box center (through shadow roots) as the source of truth. Prototype: 50 candidates in 2.5–6.6 ms, all test cases correct (covered-by-modal, disabled, display:none, visibility:hidden, off-screen). Playwright per-element isVisible+isEnabled: 131 ms for the same 50.

**Later (optional).** APC as an extra candidate/label source behind feature detection; needs `@bufbuild/protobuf` + Stagehand's vendored proto (MIT).

**Known gaps.** Partially covered elements (center clear, edges covered), iframes, transparent `pointer-events:none` overlays.
