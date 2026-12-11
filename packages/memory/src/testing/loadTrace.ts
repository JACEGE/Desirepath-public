import { readFileSync } from "node:fs";
import { type Transition, TransitionSchema } from "@desirepath/core";
import { z } from "zod";

/** Loads a recorded trace from fixtures/traces/<name>.json, validated through Zod. */
export function loadTrace(name: string): Transition[] {
  const url = new URL(`../../../../fixtures/traces/${name}.json`, import.meta.url);
  return z.array(TransitionSchema).parse(JSON.parse(readFileSync(url, "utf8")));
}
