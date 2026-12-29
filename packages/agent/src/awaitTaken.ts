import { setTimeout as sleep } from "node:timers/promises";
import type { CDPSession, Locator } from "playwright";
import { z } from "zod";
import type { Limits } from "./abort.js";
import { SHOWS_SECRET } from "./secretForms.js";

/** For a form that would send a secret by itself. */
const PATIENCE_MS = 1500;
/** Until then a page may still take over what it shows, as frameworks do with finished HTML. */
const GROWN_MS = 800;
const LOOK_MS = 50;

type Pressed = { target: Locator; kind: "click" | "fill" | "select" | "press" };

/** `form` = the browser would send a secret by itself; `button` = without a script nothing would happen. */
const NeedSchema = z.object({ of: z.enum(["form", "button"]), ms: z.number() }).nullable();
type Need = NonNullable<z.infer<typeof NeedSchema>>;

const ACTS_BY_ITSELF = [
  "a[href], area[href], label, summary, select, textarea, option, video, audio",
  "input:not([type=button]), [popovertarget], [commandfor], [contenteditable]",
].join();

const REMEMBER_IF_NEEDED = new Function(
  "found",
  "kind",
  `${SHOWS_SECRET}
  const [el] = found;
  if (found.length !== 1 || window !== window.top) return null;
  const loaded = performance.getEntriesByType("navigation")[0]?.loadEventEnd ?? 0;
  const young = loaded > 0 ? loaded + ${GROWN_MS} - performance.now() : 0;
  const isSubmit = ["submit", "image"].includes(el.type);
  const isSent = el.form && (kind === "click" ? isSubmit : kind === "press" && el.matches("input"));
  const leadsNowhere = (link) => {
    const [hash, ...id] = link.getAttribute("href") ?? "";
    return hash === "#" && !document.getElementById(id.join(""));
  };
  const needsScript = () => {
    if (kind !== "click" || el.type === "reset") return false;
    const own = el.closest(${JSON.stringify(ACTS_BY_ITSELF)});
    return !own || leadsNowhere(own);
  };
  const need = isSent
    ? { of: "form", ms: showsSecret(el.form, isSubmit ? el : undefined) ? ${PATIENCE_MS} : 0 }
    : { of: "button", ms: needsScript() ? young : 0 };
  if (need.ms <= 0) return null;
  window.__desirepathPressed = el;
  return need;`,
) as (found: unknown, kind: string) => unknown;

const FORGET = "delete window.__desirepathPressed";

/** Listeners at the window say nothing: Playwright has its own there. */
const IS_TAKEN: Record<Need["of"], string> = {
  form: `(el) => {
    if (!el.form || hears(el, ["click"])) return true;
    for (let node = el.form; node && node !== document; node = node.parentNode) {
      if (hears(node, ["submit"])) return true;
    }
    return isMarked(el) || isMarked(el.form);
  }`,
  button: `(el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    const at = (root) => root?.elementFromPoint(x + width / 2, y + height / 2);
    let hit = at(document) ?? el;
    for (let inner = at(hit.shadowRoot); inner && inner !== hit; inner = at(hit.shadowRoot)) hit = inner;
    const upFrom = (node) => (node ? [node, ...upFrom(node.parentNode ?? node.host)] : []);
    const path = upFrom(hit).includes(el) ? upFrom(hit) : upFrom(el);
    const events = ["click", "mousedown", "mouseup", "pointerdown", "pointerup"];
    return isMarked(el) || path.some((node) => hears(node, events));
  }`,
};

const lookAt = (of: Need["of"]): string => `(() => {
  const el = window.__desirepathPressed;
  const hears = (node, events) => {
    const heard = getEventListeners(node);
    return events.some((event) => (heard[event] ?? []).length > 0);
  };
  const isForeign = (key) => Number.isNaN(Number(key)) && !key.startsWith("__desirepath");
  const isMarked = (node) => Object.keys(node).some(isForeign);
  const isTaken = ${IS_TAKEN[of]};
  if (el?.isConnected && !isTaken(el)) return false;
  ${FORGET};
  return true;
})()`;

async function isTaken(session: CDPSession, of: Need["of"]): Promise<boolean> {
  const look = { expression: lookAt(of), includeCommandLineAPI: true, returnByValue: true };
  const answer = await session.send("Runtime.evaluate", look).catch(() => undefined);
  return answer?.result.value !== false;
}

/** Waits until the page listens to what is about to be pressed, and returns for how long it did. */
export async function awaitTaken(
  session: CDPSession,
  { target, kind }: Pressed,
  { signal, timeoutMs }: Limits,
): Promise<number> {
  if (kind !== "click" && kind !== "press") return 0;
  const from = performance.now();
  const need = NeedSchema.parse(
    await target.evaluateAll(REMEMBER_IF_NEEDED, kind).catch(() => null),
  );
  if (!need || (await isTaken(session, need.of))) return 0;
  const deadline = from + Math.min(need.ms, timeoutMs / 3);
  let taken = false;
  while (!taken && !signal.aborted && performance.now() < deadline) {
    await sleep(LOOK_MS, undefined, { signal }).catch(() => undefined);
    taken = await isTaken(session, need.of);
  }
  if (!taken) await session.send("Runtime.evaluate", { expression: FORGET }).catch(() => undefined);
  signal.throwIfAborted();
  return performance.now() - from;
}
