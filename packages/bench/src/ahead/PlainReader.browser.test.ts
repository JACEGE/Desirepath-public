import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PlainReader } from "./PlainReader.js";

const HTML = `<!doctype html><title>Shop</title>
  <h1>Blue Mug</h1><p>12 euro (new!)</p>
  <a href="/cart">Cart  (0)</a> <button hidden>Pay</button> <button><i></i></button>
  <label>Your name <input /></label>
  <details><summary>More</summary><div tabindex="0">Pick a colour</div></details>
  <script>document.body.append("Added later");</script>`;

let reader: PlainReader;
beforeAll(async () => {
  reader = await PlainReader.open();
  expect(await reader.read(HTML)).toBe(true);
});
afterAll(async () => reader.close());

describe("a page read without its scripts", () => {
  it.each([
    ["link", "cart (0)", true],
    ["link", "Cart", false],
    ["textbox", "Your name", true],
    ["button", "Your name", false],
    ["button", "Pay", false],
    ["generic", "More", true],
    ["generic", "12 euro (new!)", true],
    ["generic", "12 euro", false],
    ["generic", "Added later", false],
    ["button", "", false],
  ])("tells whether it holds a control: %s %s", async (role, name, holds) => {
    expect(await reader.holds({ role, name })).toBe(holds);
  });

  it("tells how many of the words of the real page it shows", async () => {
    expect(await reader.shareOf("Blue mug, 12 EURO")).toBe(1);
    expect(await reader.shareOf("Blue mug, added later")).toBe(0.5);
    expect(await reader.shareOf("")).toBe(0);
  });
});
