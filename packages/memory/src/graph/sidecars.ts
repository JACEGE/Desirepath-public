import type { Database } from "better-sqlite3";
import { FINGERPRINT_VERSION } from "@desirepath/core";
import { z } from "zod";
import type { StateUrl } from "../routing/shortcuts.js";

/** What the run that learned a goal cost. */
export type GoalRun = { steps: number; durationMs: number };

const StateUrlRowSchema = z.object({ origin: z.string(), state_hash: z.string(), url: z.string() });
const GoalRunRowSchema = z.object({ steps: z.number(), duration_ms: z.number() });

export function saveStateUrl(db: Database, { state, url }: StateUrl): void {
  db.prepare("INSERT OR IGNORE INTO state_urls (origin, state_hash, url) VALUES (?, ?, ?)").run(
    state.origin,
    state.hash,
    url,
  );
}

export function readStateUrls(db: Database): StateUrl[] {
  return db
    .prepare("SELECT * FROM state_urls ORDER BY rowid")
    .all()
    .map((raw) => {
      const r = StateUrlRowSchema.parse(raw);
      return {
        state: { version: FINGERPRINT_VERSION, origin: r.origin, hash: r.state_hash },
        url: r.url,
      };
    });
}

export function saveGoalRun(db: Database, goal: string, run: GoalRun): void {
  db.prepare(
    "INSERT OR REPLACE INTO goal_runs (goal, steps, duration_ms, updated) VALUES (?,?,?,?)",
  ).run(goal, run.steps, run.durationMs, new Date().toISOString());
}

export function readGoalRun(db: Database, goal: string): GoalRun | undefined {
  const raw = db.prepare("SELECT steps, duration_ms FROM goal_runs WHERE goal = ?").get(goal);
  if (raw === undefined) return undefined;
  const r = GoalRunRowSchema.parse(raw);
  return { steps: r.steps, durationMs: r.duration_ms };
}
