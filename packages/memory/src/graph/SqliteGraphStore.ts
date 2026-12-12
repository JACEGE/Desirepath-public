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
import { NavigationGraph } from "./NavigationGraph.js";
import { initialDurations, mergeObserved } from "./mergeTransition.js";
import { type Outcome, applyOutcome } from "./outcome.js";
import { stateKey } from "./stateKey.js";
import { assertPlaceholderOnly } from "./placeholders.js";
import { GoalTargetRowSchema, RequiredStatesSchema, fromRow, toRow } from "./rows.js";
import { migrate } from "./migrate.js";
import type { StateUrl } from "../routing/shortcuts.js";
import { type GoalRun, readGoalRun, readStateUrls, saveGoalRun, saveStateUrl } from "./sidecars.js";

/** SQLite-backed GraphStore. Pass ":memory:" for tests. */
export class SqliteGraphStore implements GraphStore {
  private readonly db: Database.Database;

  constructor(path = ":memory:") {
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    migrate(this.db);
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

  /** Persists that `goal` was completed in `terminal`, after passing `requiredStates`. */
  async markGoalReached(
    goal: string,
    terminal: StateFingerprint,
    requiredStates: readonly StateFingerprint[] = [],
  ): Promise<void> {
    goal = normalizeGoalText(goal);
    const graph = new NavigationGraph();
    for (const g of this.loadGoalRows()) {
      if (g.goal === goal) graph.markGoalReached(goal, g.terminal, g.required);
    }
    graph.markGoalReached(goal, terminal, requiredStates);
    const target = graph.goalTargets(goal).find((x) => stateKey(x.state) === stateKey(terminal));
    this.db
      .prepare(
        "INSERT OR REPLACE INTO goal_targets (goal, origin, state_hash, required_json) VALUES (?, ?, ?, ?)",
      )
      .run(goal, terminal.origin, terminal.hash, JSON.stringify(target?.requiredStates ?? []));
  }

  private loadGoalRows(): {
    goal: string;
    terminal: StateFingerprint;
    required: StateFingerprint[];
  }[] {
    return this.db
      .prepare("SELECT * FROM goal_targets")
      .all()
      .map((raw) => {
        const r = GoalTargetRowSchema.parse(raw);
        return {
          goal: r.goal,
          terminal: { version: FINGERPRINT_VERSION, origin: r.origin, hash: r.state_hash },
          required: RequiredStatesSchema.parse(JSON.parse(r.required_json)),
        };
      });
  }

  /** Loads the whole graph (edges, durations, goal targets) into memory for planning. */
  loadGraph(): NavigationGraph {
    const graph = new NavigationGraph();
    for (const raw of this.db.prepare("SELECT * FROM transitions ORDER BY rowid").all()) {
      const { transition, durations } = fromRow(raw);
      graph.set(transition, durations);
    }
    for (const g of this.loadGoalRows()) graph.markGoalReached(g.goal, g.terminal, g.required);
    return graph;
  }
}
