const LIST_ROW =
  "li,tr:not(:has(table)),article,[role=listitem],[role=row]:not(:has(table)),[role=article]";
const PAGE_PART =
  "nav,aside,main,dialog,[role=navigation],[role=complementary],[role=main],[role=dialog],[role=alertdialog],[role=banner],[role=contentinfo],[role=search]";
const HEADING = "h1,h2,h3,h4,h5,h6,[role=heading],caption,legend";
const MAX_CARD_TEXT = 1000;

export const ROW_FRAGMENT = String.raw`
var spokenTexts = new Map(), textLengths = new Map(), headings;
function spokenText(node) {
  if (node.nodeType === 3) return node.data;
  if (!spokenTexts.has(node)) spokenTexts.set(node, contentText(node, undefined, undefined, spokenText));
  return spokenTexts.get(node);
}
function textLengthOf(node) {
  if (!textLengths.has(node)) textLengths.set(node, node.textContent.length);
  return textLengths.get(node);
}
function textWithout(box, el) {
  var way = new Set([box]);
  for (var n = el; n && n !== box; n = renderedParent(n)) way.add(n);
  function read(node) {
    if (node === el) return '';
    if (!way.has(node)) return spokenText(node);
    return ' ' + Array.from(node.childNodes).map(read).join('') + ' ';
  }
  return norm(read(box));
}
function listRowOf(el) {
  for (var n = renderedParent(el); n; n = renderedParent(n)) {
    if (n.matches('${LIST_ROW}') && textWithout(n, el)) return n;
  }
  return undefined;
}
function isPagePart(box) {
  if (box.matches('${PAGE_PART}')) return true;
  return box.matches('header,footer') && !(box.parentElement && box.parentElement.closest('article,aside,main,nav,section'));
}
function countAround(twins) {
  var counts = new Map();
  twins.forEach(function (twin) {
    for (var n = twin; n; n = renderedParent(n)) counts.set(n, (counts.get(n) || 0) + 1);
  });
  return counts;
}
function cardAround(el, counts) {
  var box = el;
  for (var p = renderedParent(el); p && p !== document.body && counts.get(p) === 1; p = renderedParent(p)) {
    if (isPagePart(box) || textLengthOf(p) > ${MAX_CARD_TEXT}) break;
    box = p;
  }
  return textWithout(box, el) ? box : undefined;
}
function rowAround(el, role, group) {
  if (group.twins.length < 2) return role === 'button' ? listRowOf(el) : undefined;
  var row = listRowOf(el);
  return row && group.counts.get(row) === 1 ? row : cardAround(el, group.counts) || row;
}
function headingAbove(box) {
  headings = headings || Array.from(document.querySelectorAll('${HEADING}')).filter(isExposed);
  for (var host = box.getRootNode().host; host; host = box.getRootNode().host) box = host;
  var from = 0, to = headings.length;
  while (from < to) {
    var middle = (from + to) >> 1;
    if (headings[middle].compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING) from = middle + 1;
    else to = middle;
  }
  while (from > 0 && headings[from - 1].contains(box)) from -= 1;
  return from > 0 ? spokenText(headings[from - 1]) : '';
}
function rowOf(el, role, group) {
  var box = rowAround(el, role, group);
  if (!box) return undefined;
  var isAlone = !group.counts || group.counts.get(box) === 1;
  var inside = isAlone ? [el] : group.twins.filter(function (twin) { return isInside(box, twin); });
  var row = { text: textWithout(box, el), nth: inside.indexOf(el) };
  group.rows.push({ row: row, box: box, reads: row.nth + ' ' + row.text });
  return row;
}
function addHeadings(rows) {
  var times = new Map();
  rows.forEach(function (r) { times.set(r.reads, (times.get(r.reads) || 0) + 1); });
  rows.forEach(function (r) {
    if (times.get(r.reads) > 1) r.row.text = norm(headingAbove(r.box) + ' ' + r.row.text);
  });
}
function addRows(out, tagged, named) {
  var groups = new Map();
  function groupKey(c) {
    if (c.name) return c.role + '::' + c.name;
    return c.role + '::::' + (c.derived && c.derived.from !== 'choice' ? c.derived.text : '');
  }
  out.forEach(function (c, i) {
    var key = groupKey(c);
    if (!groups.has(key)) groups.set(key, { twins: c.name ? named[key] : [], rows: [] });
    if (!c.name) groups.get(key).twins.push(tagged[i]);
  });
  groups.forEach(function (group) { if (group.twins.length > 1) group.counts = countAround(group.twins); });
  out.forEach(function (c, i) { c.row = rowOf(tagged[i], c.role, groups.get(groupKey(c))); });
  groups.forEach(function (group) { addHeadings(group.rows); });
}
`;
