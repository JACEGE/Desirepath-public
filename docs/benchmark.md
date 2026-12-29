# Benchmark

Compares desirepath with Stagehand on real public practice sites. Tasks and checkers: `packages/bench/TASKS.md`.

## Run it

You need both keys in `.env` and, for Stagehand 4.5, the full Chromium
(`pnpm --filter @desirepath/agent exec playwright install --with-deps chromium`).

```sh
BENCH_REPS=3 BENCH_FILE=mine.jsonl BENCH_SYSTEMS=desirepath,stagehand-v4,stagehand-v4-tuned pnpm bench
BENCH_FILES=mine.jsonl pnpm --filter @desirepath/bench bench:report
node --experimental-transform-types scripts/look-ahead.mjs packages/bench/results/mine.jsonl
```

If it stops, the same command goes on where it stopped. The second command writes tables, the third shows where the seconds of
desirepath go and why repeats needed Haiku.

| Variable          | Default      | Meaning                                                                                                                                             |
| ----------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BENCH_REPS`      | 5            | repetitions of every task                                                                                                                           |
| `BENCH_TASKS`     | all          | ids, separated by commas                                                                                                                            |
| `BENCH_SYSTEMS`   | all          | `desirepath`, `stagehand`, `stagehand-cache` (3.7.5), `stagehand-v4`, `stagehand-v4-tuned` (4.5.0)                                                  |
| `BENCH_FILE`      | `runs.jsonl` | results, in `packages/bench/results/`                                                                                                               |
| `BENCH_CAP_USD`   | 5            | stops before more than this was spent, counted over all benchmarks in this checkout                                                                 |
| `BENCH_HOLDOUT=1` | off          | takes the tasks nobody developed against                                                                                                            |
| `BENCH_LANE`      | 0            | shifts all ports, so that several can run at once, each with its own file and tasks. For development: times of runs side by side are not comparable |

## What is the same for all

- Claude Haiku 5.5 without thinking (desirepath thinks when it goes over a doubted plan again), 40 steps, 120 s, one fresh browser per run.
- The start page is loaded before the clock starts. An independent checker decides from the final page whether the task is solved.
- Cost is counted from every request, also from cancelled ones.

`stagehand-v4` is Stagehand's published tool loop. `stagehand-v4-tuned` adds what a good user would: the first snapshot is in the prompt,
every answer brings a new one, and prompt caching is on.

## What is still unfair

- For Stagehand: it is given the values of variables in plain text.
- Against Stagehand: version 4 needs the full Chromium with an extension, desirepath runs in the lighter headless shell.
- A user of Stagehand could save a script that worked and run it without a model. Only first runs are compared with it.
- The two systems count steps differently. The 120 s are what limits both alike.

## Reading the result

Say "faster" only if the 95 % interval of the paired differences excludes zero. 16 tasks times 3 are often not enough. A run that says
"done" and is not weighs more than any second saved.
