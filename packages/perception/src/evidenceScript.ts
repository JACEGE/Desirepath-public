export const EVIDENCE_TEXT_CAP = 3000;

/**
 * In-page script: the visible text of the document without anything a user typed or chose (inputs,
 * textareas, selects, editable regions). `alerts` holds alert/status messages, `text` the rest with
 * <main> first, both capped; `digest` hashes all of it in document order, digits kept.
 */
const SCRIPT = String.raw`(function () {
  var SKIP = 'script,style,noscript,template,input,textarea,select,[contenteditable]:not([contenteditable="false"])';
  var alerts = [], main = [], rest = [], all = [], buckets = new Map();
  function shown(el) { return el.checkVisibility() || getComputedStyle(el).display === 'contents'; }
  function bucketOf(el) {
    var found = buckets.get(el);
    if (found !== undefined) return found;
    if (getComputedStyle(el).visibility === 'hidden') found = null;
    else if (el.closest('[role=alert],[role=status]')) found = alerts;
    else found = el.closest('main,[role=main]') ? main : rest;
    buckets.set(el, found);
    return found;
  }
  if (document.body && document.designMode !== 'on' && !document.body.matches(SKIP)) {
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (node.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
        return node.matches(SKIP) || !shown(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      }
    });
    for (var node = walker.nextNode(); node; node = walker.nextNode()) {
      var text = node.data.replace(/\s+/g, ' ').trim();
      var bucket = text ? bucketOf(node.parentElement) : null;
      if (!bucket) continue;
      bucket.push(text);
      all.push(text);
    }
  }
  var full = all.join(' '), a = 0x811c9dc5, b = 0x01000193;
  for (var i = 0; i < full.length; i++) {
    var code = full.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
  }
  return {
    url: location.href,
    title: document.title,
    alerts: alerts.join(' ').slice(0, __CAP__),
    text: main.concat(rest).join(' ').slice(0, __CAP__),
    digest: (a >>> 0).toString(16) + '-' + (b >>> 0).toString(16)
  };
})()`;

export const EVIDENCE_SCRIPT = SCRIPT.replaceAll("__CAP__", String(EVIDENCE_TEXT_CAP));
