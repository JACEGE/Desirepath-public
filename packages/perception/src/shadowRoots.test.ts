import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomPerceiver } from "./DomPerceiver.js";
import { collectEvidence } from "./pageEvidence.js";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});
afterAll(async () => browser.close());

async function show(body: string, script = "") {
  await page.setContent(`<body>${body}<script>${script}</script></body>`);
  return new DomPerceiver().perceive(page, new AbortController().signal);
}

describe("open shadow roots", () => {
  it("offers what is inside, with working locators, and reads its text", async () => {
    const found = await show(
      `<x-switch>Night mode</x-switch><button>Save</button>`,
      `customElements.define("x-switch", class extends HTMLElement {
        constructor() {
          super();
          this.attachShadow({ mode: "open" }).innerHTML =
            "<p>Status: off</p><button><slot></slot></button><button>Save</button>";
        }
      });`,
    );
    expect(found.map((c) => c.name)).toEqual(["Save", "Night mode", "Save"]);
    for (const c of found) {
      expect(await page.locator(c.locator).getAttribute("data-desirepath-id")).toBe(c.id);
    }
    expect((await collectEvidence(page))?.text).toContain("Status: off");
  });
});

describe("card text of repeated controls", () => {
  it("finds the card without list markup", async () => {
    const card = (name: string) =>
      `<div><div><span>${name}</span></div><div><button>Add</button></div></div>`;
    const found = await show(`<div>${card("Mug")}${card("Bowl")}</div>`);
    expect(found.map((c) => c.context)).toEqual(["Mug", "Bowl"]);
  });
});
