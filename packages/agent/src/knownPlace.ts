import { createHash } from "node:crypto";
import type { Candidate, Row, RowHash, Transition } from "@desirepath/core";
import { ENTER_FRAME } from "@desirepath/perception";
import type { ValueMask } from "./script/ValueMask.js";

const HASH_LENGTH = 16;
const NUMBER = /\p{Nd}+(?:[.,]\p{Nd}+)*/gu;
const CLIENT_ROUTE = /^#!?\//;

const shortHash = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, HASH_LENGTH);

const hashesOf = ({ nth, text }: Row): Required<RowHash> => ({
  read: shortHash(`${nth} ${text}`),
  unnumbered: shortHash(`${nth} ${text.replace(NUMBER, "#")}`),
});

export const calledName = ({ name, nameFrom }: Candidate): string =>
  nameFrom === "choice" ? "" : name;

export const frameOf = (locator: string): string =>
  locator.slice(0, locator.lastIndexOf(ENTER_FRAME) + 1);

function once(values: readonly string[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const again = new Set<string>();
  for (const value of values) (seen.has(value) ? again : seen).add(value);
  return new Set(values.filter((value) => !again.has(value)));
}

function toldApart(rows: readonly Row[]): RowHash[] {
  const hashes = rows.map(hashesOf);
  const reads = once(hashes.map((hash) => hash.read));
  const unnumbered = once(hashes.map((hash) => hash.unnumbered));
  return hashes.map((hash) => ({
    ...(reads.has(hash.read) ? { read: hash.read } : {}),
    ...(unnumbered.has(hash.unnumbered) ? { unnumbered: hash.unnumbered } : {}),
  }));
}

export function hashRows(candidates: readonly Candidate[]): Candidate[] {
  const groups = new Map<string, { ids: string[]; rows: Row[] }>();
  for (const c of candidates) {
    if (!c.row) continue;
    const kind = JSON.stringify([c.role, calledName(c), frameOf(c.locator)]);
    const equal = groups.get(kind) ?? { ids: [], rows: [] };
    groups.set(kind, equal);
    equal.ids.push(c.id);
    equal.rows.push(c.row);
  }
  const hashes = new Map<string, RowHash>();
  for (const { ids, rows } of groups.values()) {
    toldApart(rows).forEach((hash, i) => hashes.set(ids[i] ?? "", hash));
  }
  return candidates.map((c) => (hashes.has(c.id) ? { ...c, rowHash: hashes.get(c.id) } : c));
}

export function hashPath(url: string, mask: ValueMask | undefined): string {
  if (!URL.canParse(url)) return shortHash(url);
  const { pathname, hash } = new URL(url);
  const path = CLIENT_ROUTE.test(hash) ? pathname + hash.replace(/\?.*$/, "") : pathname;
  return shortHash(mask?.text(path) ?? path);
}

export function onPath(step: Transition, pathHash: string | undefined): Transition {
  const { action } = step;
  if (!step.sideEffect || pathHash === undefined || !("target" in action)) return step;
  return { ...step, action: { ...action, pathHash } };
}
