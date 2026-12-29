import type { StateFingerprint, Transition } from "@desirepath/core";
import type { NavigationGraph } from "../graph/NavigationGraph.js";
import { stateKey } from "../graph/stateKey.js";

/** A state together with the URL it was reached at (known to the caller, not part of the fingerprint). */
export type StateUrl = { state: StateFingerprint; url: string };

/** Assumed duration of a goto before any measurement. */
const DEFAULT_GOTO_DURATION_MS = 1500;
/** Optimistic prior success rate of a shortcut until it has been replayed. */
const DEFAULT_SHORTCUT_SUCCESS_RATE = 0.9;

export type ShortcutOptions = {
  /** Assumed duration of a goto before any measurement. */
  gotoDurationMs?: number;
  /** Optimistic prior until the edge has been replayed. */
  successRate?: number;
  now?: Date;
};

const VOLATILE_PARAMS = new Set([
  "token",
  "session",
  "sid",
  "otp",
  "nonce",
  "code",
  "state",
  "sig",
  "signature",
  "csrf",
  "jwt",
  "auth",
  "ticket",
  "password",
  "secret",
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONG_HEX = /^[0-9a-f]{16,}$/i;
const BASE64ISH = /^[A-Za-z0-9+/_=-]{16,}$/;

function looksOpaque(segment: string): boolean {
  if (UUID.test(segment) || LONG_HEX.test(segment)) return true;
  // Mixed case + digit distinguishes base64 ids from lower-case slugs like "my-long-article-title".
  return (
    BASE64ISH.test(segment) && /[a-z]/.test(segment) && /[A-Z]/.test(segment) && /\d/.test(segment)
  );
}

function paramsVolatile(params: URLSearchParams): boolean {
  for (const [name, value] of params) {
    const n = name.toLowerCase();
    if (VOLATILE_PARAMS.has(n) || n.includes("token") || n.includes("session")) return true;
    if (looksOpaque(value)) return true;
  }
  return false;
}

/** True when the URL can be re-visited later: no session tokens, one-time ids or credentials. */
export function isStableUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.username || u.password) return false;
  if (u.pathname.split("/").some((seg) => looksOpaque(decodeURIComponent(seg)))) return false;
  if (paramsVolatile(u.searchParams)) return false;
  const frag = u.hash.slice(1);
  return !(frag.includes("=") && paramsVolatile(new URLSearchParams(frag)));
}

/**
 * Drops URLs that were seen for more than one state: the URL alone does not identify the state
 * (e.g. a login form and the dashboard that replaces it on the same page), so a goto to it would
 * mostly land somewhere else.
 */
export function dropAmbiguousUrls(urls: readonly StateUrl[]): StateUrl[] {
  const counts = new Map<string, number>();
  for (const { url } of urls) counts.set(url, (counts.get(url) ?? 0) + 1);
  return urls.filter(({ url }) => counts.get(url) === 1);
}

/**
 * Gives the `goto` edges that leave a state: to every other known state of its origin whose URL is stable. A
 * goto costs the same from everywhere, so a way never gets shorter by taking one later than at its start.
 * None leaves a page that was not in the graph: what the task means there may be something else.
 */
export function shortcutsIn(
  graph: Pick<NavigationGraph, "allStates">,
  urls: readonly StateUrl[],
  opts: ShortcutOptions = {},
): (from: StateFingerprint) => Transition[] {
  const {
    gotoDurationMs = DEFAULT_GOTO_DURATION_MS,
    successRate = DEFAULT_SHORTCUT_SUCCESS_RATE,
    now = new Date(),
  } = opts;
  const known = new Set(graph.allStates().map(stateKey));
  const stable = dropAmbiguousUrls(urls).filter(({ url }) => isStableUrl(url));
  return (from) => {
    if (!known.has(stateKey(from))) return [];
    const others = stable.filter(
      ({ state }) => state.origin === from.origin && stateKey(state) !== stateKey(from),
    );
    return others.map(({ state, url }) => ({
      from,
      goal: "goto",
      action: { kind: "goto", url },
      to: state,
      sideEffect: false,
      requires: false,
      cost: { medianDurationMs: gotoDurationMs, successRate },
      stats: { hits: 0, failures: 0, lastSeen: now.toISOString() },
      decidedBy: "graph",
    }));
  };
}
