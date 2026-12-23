import { z } from "zod";

/** Frames smaller than this are tracking pixels and ad slivers. */
const MIN_FRAME_SIZE = 30;

/**
 * Runs in the parent document on a frame's element: null when the frame cannot be used (hidden,
 * tiny, covered), else where its content starts and a selector that finds it again after a reload.
 */
const PROBE_BODY = `
  const box = el.getBoundingClientRect();
  if (box.width < ${MIN_FRAME_SIZE} || box.height < ${MIN_FRAME_SIZE}) return null;
  if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return null;
  if (el.closest('[aria-hidden="true"],[inert]')) return null;
  const hit = el.getRootNode().elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  if (hit && hit !== el) return null;
  const tag = el.tagName.toLowerCase();
  const found = ["id", "name", "title", "src"].map((attr) => {
    const value = el.getAttribute(attr);
    // A query string in src usually holds a session or ad token that changes on reload.
    if (!value || value.length > 200 || /[\\\\\\n\\r]/.test(value) || (attr === "src" && value.includes("?")))
      return null;
    return tag + "[" + attr + "=" + JSON.stringify(value) + "]";
  }).find((selector) => selector && document.querySelectorAll(selector).length === 1);
  const path = [];
  for (let node = el; node && node.nodeType === 1; node = node.parentNode) {
    let index = 1;
    for (let s = node.previousElementSibling; s; s = s.previousElementSibling)
      if (s.tagName === node.tagName) index++;
    path.unshift(node.tagName.toLowerCase() + "[" + index + "]");
  }
  const style = getComputedStyle(el);
  return {
    selector: found || "xpath=/" + path.join("/"),
    x: box.x + el.clientLeft + parseFloat(style.paddingLeft),
    y: box.y + el.clientTop + parseFloat(style.paddingTop),
    offscreen: box.bottom <= 0 || box.right <= 0 || box.top >= innerHeight || box.left >= innerWidth,
  };
`;

/** Playwright only calls a real function in the page, and this package has no DOM types for one. */
export const FRAME_PROBE = new Function("el", PROBE_BODY) as (element: unknown) => unknown;

export const FrameProbeSchema = z
  .object({ selector: z.string(), x: z.number(), y: z.number(), offscreen: z.boolean() })
  .nullable();
