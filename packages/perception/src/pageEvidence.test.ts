import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { EVIDENCE_TEXT_CAP } from "./evidenceScript.js";
import { collectEvidence } from "./pageEvidence.js";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});
afterAll(async () => browser.close());

async function evidenceOf(body: string) {
  await page.setContent(`<title>T</title><body>${body}</body>`);
  const evidence = await collectEvidence(page);
  if (!evidence) throw new Error("no evidence");
  return evidence;
}

describe("collectEvidence", () => {
  it("returns visible text, never typed or chosen values", async () => {
    const { text, title } = await evidenceOf(`
      <h1>Cart</h1><table><tr><td>Total</td><td>$42</td></tr></table>
      <p hidden>secret-hidden</p><p style="visibility:hidden">invisible</p>
      <input value="hunter2"><textarea>typed-note</textarea>
      <select><option selected>chosen-option</option></select>
      <div contenteditable="true">draft-text</div><script>var x = "code"</script>`);
    expect(title).toBe("T");
    expect(text).toBe("Cart Total $42");
  });

  it("keeps alerts and <main> when the text is capped", async () => {
    const { text } = await evidenceOf(
      `<nav>${"menu ".repeat(1000)}</nav><main>the content</main><div role="alert">Wrong password</div>`,
    );
    expect(text.startsWith("Wrong password the content menu")).toBe(true);
    expect(text).toHaveLength(EVIDENCE_TEXT_CAP);
  });

  it("lists the choices that are shown but not offered, and nothing else that is disabled", async () => {
    const { unavailable } = await evidenceOf(`
      <label><input type="radio" name="r" disabled> Room 12 – taken</label>
      <label><input type="radio" name="r"> Room 14</label>
      <fieldset disabled><label><input type="checkbox"> Breakfast</label></fieldset>
      <table><tr><td><input type="radio" disabled></td><td>Friday</td><td>full</td></tr></table>
      <div role="option" aria-disabled="true">18:00</div>
      <label><input type="checkbox" checked disabled> Necessary cookies</label>
      <label hidden><input type="radio" disabled> Old offer</label>
      <button disabled>Continue</button><input placeholder="Voucher" disabled>`);
    expect(unavailable).toEqual([
      "Room 12 – taken (radio)",
      "Breakfast (checkbox)",
      "Friday full (radio)",
      "18:00 (option)",
    ]);
    const many = await evidenceOf(
      Array.from(
        { length: 40 },
        (_, i) => `<label><input type="radio" disabled>Seat ${i}</label>`,
      ).join(""),
    );
    expect(many.unavailable).toHaveLength(12);
    expect(await evidenceOf("<label><input type=radio> A</label>")).not.toHaveProperty(
      "unavailable",
    );
  });

  it("reports messages and the open dialog, but no closed or empty one", async () => {
    const closed = await evidenceOf(
      `<p>List</p><dialog>Sure?</dialog><div role="dialog" hidden>Old</div><div role="dialog"></div>`,
    );
    expect(closed).not.toHaveProperty("dialog");
    expect(closed).not.toHaveProperty("alerts");
    const open = await evidenceOf(
      `<p role="status">Saved</p><dialog open><p>Delete it?</p><button>No</button><button>Yes</button></dialog>`,
    );
    expect(open).toMatchObject({
      alerts: "Saved",
      dialog: { text: "Delete it? No Yes", buttons: 2 },
    });
  });

  it("digest changes with the order of rows and with digits, also beyond the cap", async () => {
    const long = "word ".repeat(1000);
    const digest = async (rows: string) => (await evidenceOf(`<p>${long}</p>${rows}`)).digest;
    const base = await digest("<p>a 1</p><p>b 2</p>");
    expect(await digest("<p>a 1</p><p>b 2</p>")).toBe(base);
    expect(await digest("<p>b 2</p><p>a 1</p>")).not.toBe(base);
    expect(await digest("<p>a 1</p><p>b 3</p>")).not.toBe(base);
  });
});
