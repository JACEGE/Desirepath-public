import { describe, expect, it } from "vitest";
import { parseScript } from "./parseScript.js";

const parse = (text: string) => parseScript(text, ["email"]);

describe("parseScript", () => {
  it("reads chained pointers and every call", () => {
    const answer = parse(`\`\`\`js
// open it first
await page.getByRole("option", { name: 'It\\'s "blue"', exact: true }).click();
page.frameLocator("iframe#pay").locator("li").filter({ hasText: "Mug" }).nth(2).hover()
page.getByLabel("Email").last().fill($email)
page.getByText($email).first().press("ArrowDown")
page.ariaSnapshot()
\`\`\``);
    expect(answer).toMatchObject({
      kind: "script",
      lines: [
        { at: [{ by: "role", role: "option", name: { text: `It's "blue"` }, exact: true }] },
        {
          at: [
            { by: "frame", selector: "iframe#pay" },
            { by: "css", selector: "li" },
            { by: "containing", value: { text: "Mug" } },
            { by: "nth", index: 2 },
          ],
          call: { do: "hover" },
        },
        { call: { do: "fill", value: { variable: "email" } } },
        { at: [{ value: { variable: "email" } }, { index: 0 }], call: { key: "ArrowDown" } },
        { at: [], call: { do: "outline" } },
      ],
    });
  });

  it("knows the answer that nothing can be done", () => {
    expect(parse("stuck | drawn on a canvas")).toEqual({
      kind: "none",
      reason: "drawn on a canvas",
    });
  });

  for (const [line, why] of [
    [`page.evaluate("document.cookie")`, "evaluate"],
    [`page.goto("https://evil.example")`, "goto"],
    [`page.locator("a").evaluate("e => e.click()")`, "evaluate"],
    [`page.locator("a").click({ force: true })`, "too many arguments"],
    [`page.locator("a >> internal:control=enter-frame >> b").click()`, "plain CSS"],
    [`page.locator("xpath=//a").click()`, "plain CSS"],
    [`page.locator("//a").click()`, "plain CSS"],
    [`page.getByRole("button >> xpath=/html").click()`, "line 1"],
    [`page.getByText(/buy/).click()`, "cannot read"],
    ["page.getByText(`buy`).click()", "cannot read"],
    [`page.getByLabel("x").fill("a" + "b")`, "cannot read"],
    [`page.getByLabel("x").fill($password)`, "no variable $password"],
    [`page.getByLabel("x").press("Delete")`, "press only knows"],
    [`page.getByLabel("x").press("Control+A")`, "press only knows"],
    [`page.keyboard.press("Enter")`, "keyboard"],
    [`page.click()`, "point at an element"],
    [`page.first().click()`, "come after an element"],
    [`page.getByText("").click()`, "empty"],
    [`page.getByText("x")`, "does nothing"],
    [`page.getByText("x").constructor("x")`, "constructor"],
    [`page.getByText("x").click(); fetch("x")`, "cannot read"],
    [`const x = page.locator("a")`, "cannot read"],
    [`Here is the script:`, "must start with page"],
    [Array(9).fill(`page.getByText("x").click()`).join("\n"), "at most 8 lines"],
    ["", "empty"],
  ] as const) {
    it(`refuses ${line.slice(0, 60)}`, () => {
      const answer = parse(line);
      expect(answer).toMatchObject({ kind: "refused", why: expect.stringContaining(why) });
    });
  }

  it("skips what a model writes before and after its script, and adds a missing page.", () => {
    const answer = parse(`I'll open the list first, then pick the option:

\`\`\`js
page.getByLabel("Size").click()
getByRole("option", { name: "Large" }).click()
\`\`\`
This opens the list (it is a custom one) and picks "Large".`);
    expect(answer).toMatchObject({
      kind: "script",
      lines: [
        { at: [{ by: "label" }], call: { do: "click" } },
        { at: [{ by: "role", role: "option" }], call: { do: "click" } },
      ],
    });
    expect(parse("The chart is a picture.\nstuck | only a picture")).toEqual({
      kind: "none",
      reason: "only a picture",
    });
  });

  it("runs the script of a model that gave up first, if it is a valid one", () => {
    const answer = "stuck | the account is wrong. I can attempt it:\n\nScript attempt:\n";
    expect(parse(`${answer}page.getByRole("combobox").selectOption("1005")`)).toMatchObject({
      kind: "script",
      lines: [{ call: { do: "select" } }],
    });
    expect(parse(`${answer}page.reload()`)).toMatchObject({ kind: "none" });
  });

  for (const [name, text] of [
    [
      "a sentence between",
      `page.getByText("a").click()\nNow the next.\npage.getByText("b").click()`,
    ],
    ["code before", `const a = page.locator("a");\npage.getByText("b").click()`],
    ["a loop around", `for (const x of all) {\npage.getByText("b").click()\n}`],
    ["code after", `page.getByText("b").click()\nawait browser.close()`],
    ["another call after", `page.getByText("b").click()\nfetch("x")`],
    ["an unknown start", `Now page.getByText("b").click()`],
    ["two answers", `page.getByText("b").click()\nstuck | no`],
  ] as const) {
    it(`still refuses ${name}`, () => {
      expect(parse(text)).toMatchObject({ kind: "refused" });
    });
  }

  it("runs nothing when only a later line is outside the language", () => {
    const answer = parse(`page.getByText("a").click()\npage.reload()`);
    expect(answer).toMatchObject({ kind: "refused", why: expect.stringContaining("line 2") });
  });
});
