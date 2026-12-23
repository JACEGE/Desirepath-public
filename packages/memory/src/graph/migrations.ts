/** Schema migrations, applied in order and tracked via PRAGMA user_version. SQL is inlined so the build needs no asset copying. */
export const MIGRATIONS: readonly { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
CREATE TABLE transitions (
  key                TEXT PRIMARY KEY,
  from_version       INTEGER NOT NULL,
  origin             TEXT NOT NULL,
  from_hash          TEXT NOT NULL,
  to_origin          TEXT NOT NULL,
  to_hash            TEXT NOT NULL,
  goal               TEXT NOT NULL,
  action_json        TEXT NOT NULL,
  side_effect        INTEGER NOT NULL,
  requires           INTEGER NOT NULL,
  median_duration_ms REAL NOT NULL,
  success_rate       REAL NOT NULL,
  durations_json     TEXT NOT NULL,
  hits               INTEGER NOT NULL,
  failures           INTEGER NOT NULL,
  last_seen          TEXT NOT NULL,
  decided_by         TEXT NOT NULL
);

CREATE INDEX idx_transitions_from ON transitions (origin, from_hash);

CREATE TABLE goal_targets (
  goal            TEXT NOT NULL,
  origin          TEXT NOT NULL,
  state_hash      TEXT NOT NULL,
  required_json   TEXT NOT NULL,
  PRIMARY KEY (goal, origin, state_hash)
);
`,
  },
  {
    version: 2,
    sql: `
CREATE TABLE state_urls (
  origin      TEXT NOT NULL,
  state_hash  TEXT NOT NULL,
  url         TEXT NOT NULL,
  PRIMARY KEY (origin, state_hash)
);

CREATE TABLE goal_runs (
  goal         TEXT PRIMARY KEY,
  steps        INTEGER NOT NULL,
  duration_ms  REAL NOT NULL,
  updated      TEXT NOT NULL
);
`,
  },
  {
    version: 3,
    // Fingerprint version 2 (whole page, scroll independent) hashes differently from version 1
    // (viewport only). Hashes cannot be recomputed, so the old edges can never match a new state;
    // they and the tables keyed by state hash (which carry no version) are dropped.
    sql: `
DELETE FROM transitions WHERE from_version < 2;
DELETE FROM goal_targets;
DELETE FROM state_urls;
`,
  },
  {
    version: 4,
    // A goal is a recorded route now, not only an end state. What an old end state needed on the way
    // is unknown, so those goals are learned again. Their edges stay, and so does goal_targets: it is
    // no longer read here, but an older program version still opens the database with it.
    sql: `
CREATE TABLE goal_routes (
  goal          TEXT NOT NULL,
  origin        TEXT NOT NULL,
  state_hash    TEXT NOT NULL,
  steps_json    TEXT NOT NULL,
  free          INTEGER NOT NULL,
  evidence_json TEXT NOT NULL,
  PRIMARY KEY (goal, origin, state_hash, steps_json)
);
`,
  },
];
