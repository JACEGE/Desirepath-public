import Database from "better-sqlite3";
import {
  FINGERPRINT_VERSION,
  type GraphStore,
  type StateFingerprint,
  type Transition,
  type TransitionKey,
  normalizeGoalText,
  transitionKey,
} from "@desirepath/core";
import { type GoalRoute, NavigationGraph } from "./NavigationGraph.js";
import { initialDurations, mergeObserved } from "./mergeTransition.js";
import { type Outcome, applyOutcome } from "./outcome.js";
import { assertPlaceholderOnly } from "./placeholders.js";
import { GoalRouteRowSchema, fromRow, toRow } from "./rows.js";
import { migrate } from "./migrate.js";
import type { StateUrl } from "../routing/shortcuts.js";
import { type GoalRun, readGoalRun, readStateUrls, saveGoalRun, saveStateUrl } from "./sidecars.js";

/** Until 2026-12-29 a goto edge was stored from every state to every address: 32,760 for 60 goals. */
const DROP_UNUSED_SHORTCUTS =
  "DELETE FROM transitions WHERE goal = 'goto' AND hits = 0 AND failures = 0";

/** SQLite-backed GraphStore. Pass ":memory:" for tests. */
export class SqliteGraphStore implements GraphStore {
  private readonly db: Database.Database;

  constructor(path = ":memory:") {
    this.db = new Database(path);
    try {
      migrate(this.db);
      this.db.pragma("journal_mode = WAL");
      this.db.exec(DROP_UNUSED_SHORTCUTS);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  private row(key: string): unknown {
    return this.db.prepare("SELECT * FROM transitions WHERE key = ?").get(key);
  }

  private write(key: string, t: Transition, durations: readonly number[]): void {
    const r = toRow(key, t, durations);
    const cols = Object.keys(r);
    this.db
      .prepare(
        // ON CONFLICT keeps the rowid, so edge order (e.g. form-fill order) is stable across updates.
        `INSERT INTO transitions (${cols.join(",")}) VALUES (${cols.map((c) => `@${c}`).join(",")})
         ON CONFLICT(key) DO UPDATE SET ${cols
           .filter((c) => c !== "key")
           .map((c) => `${c}=excluded.${c}`)
           .join(",")}`,
      )
      .run(r);
  }

  /** Inserts a new edge or merges into the existing one. Throws LiteralValueError for non-placeholder values. */
  async upsertTransition(t: Transition): Promise<void> {
    assertPlaceholderOnly(t);
    const key = transitionKey(t);
    const raw = this.row(key);
    if (raw === undefined) {
      this.write(key, t, initialDurations(t));
      return;
    }
    const next = mergeObserved(fromRow(raw), t);
    this.write(key, next.transition, next.durations);
  }

  async outgoing(from: StateFingerprint): Promise<Transition[]> {
    const rows = this.db
      .prepare(
        "SELECT * FROM transitions WHERE origin = ? AND from_hash = ? AND from_version = ? ORDER BY rowid",
      )
      .all(from.origin, from.hash, from.version);
    return rows.map((r) => fromRow(r).transition);
  }

  /** Unknown edges are ignored (the edge may have been pruned). */
  async recordOutcome(edge: TransitionKey, outcome: Outcome): Promise<void> {
    const raw = this.row(edge);
    if (raw === undefined) return;
    const old = fromRow(raw);
    const next = applyOutcome(old.transition, old.durations, outcome);
    this.write(edge, next.transition, next.durations);
  }

  /** Remembers the first URL a state was seen at (a later sighting never replaces it). */
  async recordStateUrl(entry: StateUrl): Promise<void> {
    saveStateUrl(this.db, entry);
  }

  async stateUrls(): Promise<StateUrl[]> {
    return readStateUrls(this.db);
  }

  /** Remembers what the model-driven run that learned `goal` cost (for saved-steps metrics). */
  async recordGoalRun(goal: string, run: GoalRun): Promise<void> {
    saveGoalRun(this.db, normalizeGoalText(goal), run);
  }

  async goalRun(goal: string): Promise<GoalRun | undefined> {
    return readGoalRun(this.db, normalizeGoalText(goal));
  }

  /** Persists one way `goal` was completed; the same way again refreshes its evidence. */
  async recordGoalRoute(goal: string, route: GoalRoute): Promise<void> {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO goal_routes (goal, origin, state_hash, steps_json, free, evidence_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(...goalRouteId(goal, route), route.free, JSON.stringify(route.evidence));
  }

  /** Drops a route that no longer leads to the goal; its edges stay. */
  async forgetGoalRoute(goal: string, route: GoalRoute): Promise<void> {
    this.db
      .prepare(
        "DELETE FROM goal_routes WHERE goal = ? AND origin = ? AND state_hash = ? AND steps_json = ?",
      )
      .run(...goalRouteId(goal, route));
  }

  /** Loads the whole graph (edges, durations, goal routes) into memory for planning. */
  loadGraph(): NavigationGraph {
    const graph = new NavigationGraph();
    for (const raw of this.db.prepare("SELECT * FROM transitions ORDER BY rowid").all()) {
      const { transition, durations } = fromRow(raw);
      graph.set(transition, durations);
    }
    for (const raw of this.db.prepare("SELECT * FROM goal_routes ORDER BY rowid").all()) {
      const r = GoalRouteRowSchema.parse(raw);
      graph.addGoalRoute(r.goal, {
        state: { version: FINGERPRINT_VERSION, origin: r.origin, hash: r.state_hash },
        steps: r.steps_json.map((key) => key as TransitionKey),
        free: r.free,
        evidence: r.evidence_json,
      });
    }
    return graph;
  }
}

function goalRouteId(goal: string, { state, steps }: GoalRoute): [string, string, string, string] {
  return [normalizeGoalText(goal), state.origin, state.hash, JSON.stringify(steps)];
}
