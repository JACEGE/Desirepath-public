import { COLLECT_FRAGMENT } from "./collectFragment.js";
import { TOGGLE_FRAGMENT } from "./toggleFragment.js";
import { UNAVAILABLE_FRAGMENT } from "./unavailableFragment.js";

export const EVIDENCE_TEXT_CAP = 3000;
const DIALOG_TEXT_CAP = 300;

/**
 * In-page script: the visible text of the document without anything a user typed or chose (inputs,
 * textareas, selects, editable regions), open shadow roots included. `alerts` holds alert/status messages, `text` the rest with
 * <main> first, both capped; `dialog` is the last open one; `digest` hashes all of it in document order, digits kept.
 */
const SCRIPT = String.raw`(function () {
  __FRAGMENTS__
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
  function read(root, only) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (node.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
        if (node.matches(SKIP) || !shown(node)) return NodeFilter.FILTER_REJECT;
        return node.shadowRoot ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    for (var node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === 1) { read(node.shadowRoot, only); continue; }
      var text = node.data.replace(/\s+/g, ' ').trim();
      var parent = node.parentElement || node.getRootNode().host;
      var bucket = text ? bucketOf(parent) : null;
      if (!bucket) continue;
      if (only) { only.push(text); continue; }
      bucket.push(text);
      all.push(text);
    }
  }
  if (document.body && document.designMode !== 'on' && !document.body.matches(SKIP)) read(document.body);
  var full = all.join(' '), a = 0x811c9dc5, b = 0x01000193;
  for (var i = 0; i < full.length; i++) {
    var code = full.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
  }
  var dialogs = Array.from(document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]'))
    .filter(shown);
  var top = dialogs[dialogs.length - 1], said = [];
  if (top) read(top, said);
  var entry = performance.getEntriesByType('navigation')[0];
  return {
    url: location.href,
    status: (entry && entry.responseStatus) || undefined,
    title: document.title,
    dialog: said.length ? {
      text: said.join(' ').slice(0, __DIALOG__),
      buttons: top.querySelectorAll('button,[role=button],input[type=button],input[type=submit]').length
    } : undefined,
    unavailable: unavailableChoices(),
    alerts: alerts.join(' ').slice(0, __CAP__),
    text: main.concat(rest).join(' ').slice(0, __CAP__),
    digest: (a >>> 0).toString(16) + '-' + (b >>> 0).toString(16)
  };
})()`;

export const EVIDENCE_SCRIPT = SCRIPT.replaceAll("__CAP__", String(EVIDENCE_TEXT_CAP))
  .replace("__DIALOG__", String(DIALOG_TEXT_CAP))
  .replace("__FRAGMENTS__", () => COLLECT_FRAGMENT + TOGGLE_FRAGMENT + UNAVAILABLE_FRAGMENT);
