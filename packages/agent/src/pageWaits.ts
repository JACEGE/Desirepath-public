import { CONTENT_SIGNS } from "./contentSigns.js";
import { WORK_SIGNS } from "./workSigns.js";

/** Remembers what the page shows before an action. A new document does not have it. */
export const REMEMBER_PAGE = `(() => {${CONTENT_SIGNS}${WORK_SIGNS}
  if (!document.body) return;
  const before = {
    route: routeOf(),
    text: document.body.innerText,
    seen: new WeakSet(document.querySelectorAll(MEDIA)),
    content: shows(document.body, FRAME),
  };
  rememberWork(before);
  window.__desirepathBefore = before;
})()`;

const LOOK_MS = 100;

/** Resolves to "none" at once when `waiting` does not hold, to "over" when it ends, or to "late" after `capMs`. */
const until = (waiting: string, capMs: number): string => `
  if (!${waiting}()) return "none";
  if (${capMs} <= 0) return "late";
  const started = performance.now();
  return new Promise((resolve) => {
    const timer = setInterval(() => {
      const late = performance.now() - started >= ${capMs};
      if (!late && ${waiting}()) return;
      clearInterval(timer);
      resolve(late ? "late" : "over");
    }, ${LOOK_MS});
  });`;

/** Waits while the page has not built its content yet. */
export const awaitContent = (capMs: number): string =>
  `(() => {${CONTENT_SIGNS}${until("isMissing", capMs)}})()`;

/** Whether it does so now, whatever else it shows meanwhile. */
export const IS_AT_WORK = `(() => {${CONTENT_SIGNS}${WORK_SIGNS} return showsWork(); })()`;

/** Waits while the page says or draws that it is still at work on the last step. */
export const awaitWork = (capMs: number): string =>
  `(() => {${CONTENT_SIGNS}${WORK_SIGNS}${until("isWorking", capMs)}})()`;
