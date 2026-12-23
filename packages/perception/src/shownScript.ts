/**
 * In-page script: every text a picture of the document can show, with its box, in document order and open
 * shadow roots included; the fields that hold something (only where they are, not what they hold); and
 * the places whose content no script can read. It is not told what to look for: a page could listen.
 */
export const SHOWN_SCRIPT = String.raw`(function () {
  var texts = [], filled = [], opaque = [], range = document.createRange();
  var SKIP = /^(script|style|noscript|template|iframe|frame|head)$/;
  var CAPTION = /^(button|submit|reset)$/, NO_TEXT = /^(hidden|checkbox|radio|range|color|image)$/;
  function place(r) {
    if (r.width <= 0 || r.height <= 0 || r.right <= 0 || r.bottom <= 0) return null;
    if (r.left >= innerWidth || r.top >= innerHeight) return null;
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  function mark(list, el) {
    var box = place(el.getBoundingClientRect());
    if (box) list.push(box);
  }
  function say(text, r, choice) {
    var box = text && /\S/.test(text) ? place(r) : null;
    if (box) texts.push({ text: text, box: box, choice: choice });
  }
  function field(el, tag) {
    var type = tag === 'input' ? el.type : tag, r = el.getBoundingClientRect();
    if (CAPTION.test(type)) say(el.value, r, false);
    else if (!NO_TEXT.test(type)) {
      if (el.value || (el.validity && el.validity.badInput)) mark(filled, el);
      else say(el.placeholder, r, false);
    }
  }
  function chosen(el) {
    var r = el.getBoundingClientRect();
    Array.prototype.forEach.call(el.selectedOptions, function (o) { say(o.text, r, true); say(o.value, r, true); });
  }
  /** A component that takes up room although nothing of it is drawn here: its inside is closed. */
  function closed(el, tag) {
    if (tag.indexOf('-') < 0 || el.shadowRoot || !place(el.getBoundingClientRect())) return false;
    range.selectNodeContents(el);
    return range.getClientRects().length === 0;
  }
  function visit(el) {
    var tag = el.localName;
    if (SKIP.test(tag)) return;
    if (tag === 'input' || tag === 'textarea') return field(el, tag);
    if (tag === 'canvas' || tag === 'embed' || tag === 'object' || closed(el, tag)) mark(opaque, el);
    if (tag === 'select') chosen(el);
    if (el.shadowRoot) walk(el.shadowRoot);
    walk(el);
  }
  function walk(parent) {
    for (var n = parent.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 1) visit(n);
      else if (n.nodeType === 3 && /\S/.test(n.data)) {
        range.selectNodeContents(n);
        say(n.data, range.getBoundingClientRect(), false);
      }
    }
  }
  if (document.documentElement) walk(document.documentElement);
  return { texts: texts, filled: filled, opaque: opaque };
})()`;

/** Runs on a frame's element: where its content is drawn. `plain` = not scaled, turned or skewed. */
const PLACE_BODY = `
  const box = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const inset = (side) => parseFloat(style["padding" + side]);
  let plain = Math.abs(box.width - el.offsetWidth) < 1 && Math.abs(box.height - el.offsetHeight) < 1;
  for (let node = el; node; node = node.parentElement || node.getRootNode().host) {
    const { transform, rotate, scale } = getComputedStyle(node);
    if (/matrix3d/.test(transform) || (rotate && rotate !== "none") || (scale && scale !== "none")) plain = false;
    const turned = /^matrix\\(([^,]+), ([^,]+), ([^,]+), ([^,]+)/.exec(transform);
    if (turned && turned.slice(1).join() !== "1,0,0,1") plain = false;
  }
  return {
    outer: { x: box.x, y: box.y, w: box.width, h: box.height },
    x: box.x + el.clientLeft + inset("Left"),
    y: box.y + el.clientTop + inset("Top"),
    plain,
  };
`;

/** Playwright only calls a real function in the page, and this package has no DOM types for one. */
export const FRAME_PLACE = new Function("el", PLACE_BODY) as (element: unknown) => unknown;
