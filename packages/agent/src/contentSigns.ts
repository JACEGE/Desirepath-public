/**
 * In-page: signs that the page's content is not there yet. Conservative: each one is either said by
 * the page itself (busy) or a page that shows nothing but its frame of navigation.
 */
const SIGNS = String.raw`
var FRAME = 'nav,header,footer,aside,[role=navigation],[role=banner],[role=contentinfo],[role=complementary],[role=search]';
var LAYER = 'dialog,[role=dialog],[role=alertdialog]';
var MAIN = 'main,[role=main]';
var FIELDS = 'input:not([type=hidden]),select,textarea,[contenteditable]';
var MEDIA = FIELDS + ',img,canvas,video,iframe,object,embed';
var UNREAD = 'script,style,noscript,template';
var SAID_BUSY = '[aria-busy="true"],[role=progressbar]:not([aria-valuenow]),progress:not([value])';
var DRAWN_BUSY = '[class*="skeleton" i],[class*="shimmer" i],[class*="spinner" i],[class*="loader" i]';
/** A text that only says that something is still to come. */
var WAITING = /^(loading|please wait|wird geladen|lädt|bitte warten|chargement|cargando|caricamento)(?!\p{L}).{0,20}$/iu;
function visible(el) { return el.checkVisibility({ opacityProperty: true, visibilityProperty: true }); }
function inView(el) {
  var r = el.getBoundingClientRect();
  return r.width >= 8 && r.height >= 8 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
}
/** Something at least 20 px large that is content without having text; a closed component may hold anything. */
function isPicture(el) {
  if (!el.matches(MEDIA) && el.tagName.indexOf('-') < 0) return false;
  var r = el.getBoundingClientRect();
  return r.width >= 20 && r.height >= 10;
}
/** Whether a part of the page shows anything, apart from what lies in 'skip'. Stops at the first find. */
function shows(root, skip) {
  var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: function (node) {
      if (node.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
      if (node.matches(UNREAD) || (skip && node.matches(skip)) || !(visible(node) || getComputedStyle(node).display === 'contents')) return NodeFilter.FILTER_REJECT;
      return isPicture(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    }
  });
  for (var node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 1) return true;
    var text = node.data.trim();
    if (text && !WAITING.test(text)) return true;
  }
  return false;
}
/** An endless animation tells a spinner at work from a leftover class name. */
function turns(el) {
  return el.getAnimations({ subtree: true }).some(function (a) {
    return a.playState === 'running' && a.effect && a.effect.getTiming().iterations === Infinity;
  });
}
function isBusy() {
  var said = Array.from(document.querySelectorAll(SAID_BUSY)).some(function (el) { return visible(el) && inView(el); });
  return said || Array.from(document.querySelectorAll(DRAWN_BUSY)).some(function (el) {
    return visible(el) && inView(el) && !shows(el, '') && turns(el);
  });
}
function mainParts() { return Array.from(document.querySelectorAll(MAIN)).filter(function (el) { return visible(el); }); }
function routeOf() { return location.pathname + (/^#!?\//.test(location.hash) ? location.hash : ''); }
/** Another address, but only less of what was there before: the new view has not been built. */
function onlyLost(before) {
  if (routeOf() === before.route) return false;
  var now = document.body.innerText;
  if (now.length > before.text.length * 0.7) return false;
  var fresh = now.split('\n').some(function (line) {
    var text = line.trim();
    return text && !WAITING.test(text) && !before.text.includes(text);
  });
  if (fresh || Array.from(document.querySelectorAll(MEDIA)).some(function (el) { return !before.seen.has(el) && visible(el); })) return false;
  // Text in shadow roots is not in innerText.
  return !Array.from(document.querySelectorAll('*')).some(function (el) { return el.shadowRoot; });
}
function isMissing() {
  if (!document.body || isBusy()) return true;
  var before = window.__desirepathBefore, parts = mainParts();
  if (parts.length) {
    if (!parts.some(function (el) { return shows(el, ''); })) {
      // An empty main may also be one that nobody uses; one that says "Loading" is not.
      return parts.some(function (el) { return WAITING.test(el.innerText.trim()); }) || !shows(document.body, MAIN + ',' + FRAME + ',' + LAYER);
    }
  } else {
    if (!shows(document.body, '')) return true;
    if (before && before.content && !shows(document.body, FRAME)) return true;
  }
  return !!before && onlyLost(before);
}
`;

/** Remembers what the page shows before an action. A new document does not have it. */
export const REMEMBER_CONTENT = `(() => {${SIGNS}
  if (!document.body) return;
  window.__desirepathBefore = {
    route: routeOf(),
    text: document.body.innerText,
    seen: new WeakSet(document.querySelectorAll(MEDIA)),
    content: shows(document.body, FRAME),
  };
})()`;

const LOOK_MS = 100;

/** Resolves to "there" at once, to "came" when the content turned up, or to "late" after `capMs`. */
export const awaitContent = (capMs: number): string => `(() => {${SIGNS}
  if (!isMissing()) return "there";
  const started = performance.now();
  return new Promise((resolve) => {
    const timer = setInterval(() => {
      const late = performance.now() - started >= ${capMs};
      if (!late && isMissing()) return;
      clearInterval(timer);
      resolve(late ? "late" : "came");
    }, ${LOOK_MS});
  });
})()`;
