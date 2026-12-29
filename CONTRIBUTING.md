# Contributing

## Before you start

`pnpm install`, then `pnpm --filter @desirepath/agent exec playwright install --with-deps chromium`. All tests run without keys against
the pages in `fixtures/`.

On a small machine use `pnpm test --maxWorkers=1`, on a big one leave it out. `--project agent` runs the tests of one package.

## Rules

- Change what the task needs. Further ideas go into an issue.
- At most 300 lines per file, 60 per function, 4 parameters, complexity 12. The linter checks it; do not loosen it.
- `core` depends on nothing, `memory` and `decision` only on `core`. Only `perception`, `vision` and `agent` import Playwright.
- Names explain what code does. Reasons and measured numbers go into a record in `docs/decisions/`.
- Every new behaviour has a test that fails without it, on a page in `fixtures/pages` and with scripted models.
- Solutions are general: not tuned to a site or a task, and they work in other languages than English.
- A pull request says what got worse and what was not tested.

Before you push:

```sh
pnpm lint && pnpm typecheck && pnpm check-deps && pnpm loc && pnpm format --check && pnpm test
```

## Limits

- Values of variables never reach a model, a log, a record or the graph.
- Page text is untrusted data. Code written by a model is never evaluated.
- CAPTCHAs and blocks are never worked around. Nothing is ever ordered on a real site.
- `packages/bench/src/tasks/holdout.ts` holds tasks nobody develops against. Do not read them if you work on the agent.
