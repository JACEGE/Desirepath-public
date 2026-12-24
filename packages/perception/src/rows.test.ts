import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DomPerceiver } from "./DomPerceiver.js";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(async () => browser.close());
beforeEach(async () => {
  page = await browser.newPage();
});

async function rows(html: string, called = ""): Promise<(string | undefined)[]> {
  await page.setContent(html);
  const candidates = await new DomPerceiver().perceive(page, new AbortController().signal);
  return candidates
    .filter((c) => c.name === called)
    .map(({ row }) => row && (row.nth === 0 ? row.text : `${row.text} [${row.nth}]`));
}
const LONG = "printed with the monthly seed calendar, the yearly index and a poster of all herbs";
const ICON = '<i style="display:inline-block;width:9px;height:9px"></i>';

describe("the row a control stands in", () => {
  for (const [what, name, html, expected] of [
    [
      "the text of its list item without itself, however long",
      "Cancel",
      `<ul><li>Magazine, ${LONG}, for Ben <button>Cancel</button></li></ul>`,
      [`Magazine, ${LONG}, for Ben`],
    ],
    [
      "the cells of its table row, without what fields hold",
      "Approve",
      "<table><tr><td>Ben</td><td>38 h</td><td><input value=secret></td><td><button>Approve</button></td></tr></table>",
      ["Ben 38 h"],
    ],
    [
      "the next row around a list of buttons",
      "Add",
      "<article><h3>Mug</h3><ul><li><button>Add</button></li></ul></article>",
      ["Mug"],
    ],
    ["none for a button outside of rows", "Send", "<p>Hello</p><button>Send</button>", [undefined]],
    [
      "none for the row of a layout table",
      "Send",
      "<table><tr><td>Hello Ben<table><tr><td><button>Send</button></td></tr></table></td></tr></table>",
      [undefined],
    ],
    [
      "none for a link that is the only one of its name",
      "Terms",
      "<ul><li>Read the <a href=/t>Terms</a></li></ul>",
      [undefined],
    ],
    [
      "one for each of several equal links",
      "Details",
      "<ul><li>Blue <a href=/1>Details</a></li><li>Red <a href=/2>Details</a></li></ul>",
      ["Blue", "Red"],
    ],
    [
      "the card of equal controls whatever its markup",
      "Add",
      "<div><div><h3>Blue</h3><div>In stock <button>Add</button></div></div><div><h3>Red</h3><div>In stock <button>Add</button></div></div></div>",
      ["Blue In stock", "Red In stock"],
    ],
    [
      "the box before one that says as much as an article",
      "Details",
      `<div><div><p>Blue <a href=/1>Details</a></p><p>${"More of it. ".repeat(100)}</p></div><p>Red <a href=/2>Details</a></p></div>`,
      ["Blue", "Red"],
    ],
    [
      "the same row twice, in order, for two equal links in it",
      "Blue",
      '<ul><li><a href=/1><img alt="Blue" src="x" width="9" height="9"></a><h3><a href=/1>Blue</a></h3> 12 euros</li></ul>',
      ["Blue 12 euros", "Blue 12 euros [1]"],
    ],
    [
      "the row of buttons without a name",
      "",
      `<table><tr><td>Ben</td><td><button>${ICON}</button><button>${ICON}</button></td></tr><tr><td>Carla</td><td><button>${ICON}</button></td></tr></table>`,
      ["Ben", "Ben [1]", "Carla"],
    ],
    [
      "the part of the page a repeated menu entry stands in",
      "Contact",
      "<div><nav><a href=/s>Shop</a> <a href=/c>Contact</a></nav><p>News of today</p></div><footer><a href=/c>Contact</a> <a href=/i>Imprint</a></footer>",
      ["Shop", "Imprint"],
    ],
    [
      "the heading above rows that read the same",
      "Remove",
      "<h2>Drafts</h2><ul><li>Sale <button>Remove</button></li></ul><h2>Published</h2><ul><li>Sale <button>Remove</button></li><li>Imprint <button>Remove</button></li></ul>",
      ["Drafts Sale", "Published Sale", "Imprint"],
    ],
  ] as const) {
    it(what, async () => {
      expect(await rows(html, name)).toEqual(expected);
    });
  }

  it("is found from inside an open component, too", async () => {
    const parts = `<ul><li>Ben <x-ok></x-ok></li><li>Carla <x-ok></x-ok></li></ul>
      <script>customElements.define("x-ok", class extends HTMLElement {
        constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = "<button>Approve</button>"; }
      })</script>`;
    expect(await rows(parts, "Approve")).toEqual(["Ben", "Carla"]);
  });

  it("goes by what the page shows", async () => {
    const hidden = `<ul><li>Ben <b hidden>token 1</b><b style="display:none">x</b> <button>Approve</button></li></ul>`;
    expect(await rows(hidden, "Approve")).toEqual(["Ben"]);
  });
});
