import { setTimeout as sleep } from "node:timers/promises";
import type { CDPSession, Locator } from "playwright";
import type { Limits } from "./abort.js";
import { SHOWS_SECRET } from "./secretForms.js";

const PATIENCE_MS = 1500;
const LOOK_MS = 50;

type Pressed = { target: Locator; kind: "click" | "fill" | "select" | "press" };

const REMEMBER_IF_AT_RISK = new Function(
  "found",
  "kind",
  `${SHOWS_SECRET}
  const [el] = found;
  if (found.length !== 1 || window !== window.top || !el.form) return false;
  const isButton = ["submit", "image"].includes(el.type);
  const sends = kind === "click" ? isButton : kind === "press" && el.matches("input");
  if (!sends || !showsSecret(el.form, isButton ? el : undefined)) return false;
  window.__desirepathPressed = el;
  return true;`,
) as (found: unknown, kind: string) => unknown;

const FORGET = "delete window.__desirepathPressed";

const LOOK_AT_PRESSED = `(() => {
  const el = window.__desirepathPressed;
  const hears = (node, type) => (getEventListeners(node)[type] ?? []).length > 0;
  const isForeign = (key) => Number.isNaN(Number(key)) && !key.startsWith("__desirepath");
  const isTaken = () => {
    if (!el?.isConnected || !el.form || hears(el, "click")) return true;
    for (let node = el.form; node && node !== document; node = node.parentNode) {
      if (hears(node, "submit")) return true;
    }
    return [el, el.form].some((node) => Object.keys(node).some(isForeign));
  };
  if (!isTaken()) return false;
  ${FORGET};
  return true;
})()`;

async function isTaken(session: CDPSession): Promise<boolean> {
  const look = { expression: LOOK_AT_PRESSED, includeCommandLineAPI: true, returnByValue: true };
  const answer = await session.send("Runtime.evaluate", look).catch(() => undefined);
  return answer?.result.value !== false;
}

export async function awaitTakenForm(
  session: CDPSession,
  { target, kind }: Pressed,
  { signal, timeoutMs }: Limits,
): Promise<number> {
  const from = performance.now();
  const isAtRisk = await target.evaluateAll(REMEMBER_IF_AT_RISK, kind).catch(() => false);
  if (isAtRisk !== true || (await isTaken(session))) return 0;
  const deadline = from + Math.min(PATIENCE_MS, timeoutMs / 3);
  let taken = false;
  while (!taken && !signal.aborted && performance.now() < deadline) {
    await sleep(LOOK_MS, undefined, { signal }).catch(() => undefined);
    taken = await isTaken(session);
  }
  if (!taken) await session.send("Runtime.evaluate", { expression: FORGET }).catch(() => undefined);
  signal.throwIfAborted();
  return performance.now() - from;
}
