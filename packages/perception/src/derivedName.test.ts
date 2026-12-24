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

const perceive = () => new DomPerceiver().perceive(page, new AbortController().signal);
/** `name <source of a derived name>` of every field, in page order. */
async function fields(html: string): Promise<string[]> {
  await page.setContent(html);
  return (await perceive())
    .filter((c) => c.role !== "button" && c.role !== "link")
    .map((c) => (c.nameFrom ? `${c.name} <${c.nameFrom}>` : c.name));
}
const options = "<option>---Pick---</option><option>Ada</option>";

describe("names of fields the page gives none", () => {
  for (const [what, html, expected] of [
    ["text before it", `<div>Your Name : <select>${options}</select></div>`, ["Your Name <text>"]],
    ["a label tied to nothing", "<label>Città *</label><br><input>", ["Città <text>"]],
    [
      "the box before its box",
      "<div><span>Größe:</span><div><input></div></div>",
      ["Größe <text>"],
    ],
    [
      "the cell before it",
      "<table><tr><td>Color</td><td><input></td></tr><tr><td>Nr.</td><td><input></td></tr></table>",
      ["Color <text>", "Nr. <text>"],
    ],
    [
      "only the first of several",
      "<p>Date <input name=day> <input name=birthYear></p>",
      ["Date <text>", "birth Year <attribute>"],
    ],
    [
      "text behind a checkbox",
      "<div><input type=radio>Yes <input type=radio>No</div>",
      ["Yes <text>", "No <text>"],
    ],
    [
      "the name in the code",
      "<h1>Welcome Ada !!</h1><select name=accountSelect><option>1004</select>",
      ["account Select <attribute>"],
    ],
    ["the current choice", `<select id=x>${options}</select>`, ["---Pick--- <choice>"]],
  ] as const) {
    it(`takes ${what}`, async () => {
      expect(await fields(html)).toEqual(expected);
    });
  }

  for (const [what, html, expected] of [
    ["a real name", "<div>Text <input aria-label=Real></div>", ["Real"]],
    ["another field's label", "<label for=b>Mail</label><input><input id=b>", ["", "Mail"]],
    [
      "the label of a referring field",
      "<b id=l>Mail</b><input><input aria-labelledby=l>",
      ["", "Mail"],
    ],
    [
      "the text of a checkbox before it",
      "<div><input type=checkbox> Gift <input></div>",
      ["Gift <text>", ""],
    ],
    ["a button's text", "<div><button>Help</button><input></div>", [""]],
    ["a sentence", "<p>We never share what you write here.</p><input>", [""]],
    ["text far above", '<p style="margin-bottom:200px">Shop</p><input>', [""]],
    ["hidden text", "<div><span hidden>Secret</span><input></div>", [""]],
    ["text outside its form", "<b>Shop</b><form><input></form>", [""]],
    ["a code without words", "<input name=ctl00$x><input name=q>", ["", ""]],
  ] as const) {
    it(`does not take ${what}`, async () => {
      expect(await fields(html)).toEqual(expected);
    });
  }

  it("keeps a locator the browser understands", async () => {
    await page.setContent(`<div>Your Name : <select>${options}</select></div>`);
    const [select] = await perceive();
    expect(select?.locator).toMatch(/^xpath=/);
    await page.locator(select?.locator ?? "").selectOption("Ada");
    expect(await page.locator("select").inputValue()).toBe("Ada");
  });

  it("leaves the row's text to a checkbox that has it already", async () => {
    await page.setContent("<ul><li><input type=checkbox> walk the dog</li></ul>");
    expect(await perceive()).toMatchObject([{ name: "", context: "walk the dog" }]);
  });
});
