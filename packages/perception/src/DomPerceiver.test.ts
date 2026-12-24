import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import { DomPerceiver } from "./DomPerceiver.js";
import { startFixtureServer, type FixtureServer } from "./testServer.js";

let server: FixtureServer;
let browser: Browser;
let page: Page;
const perceiver = new DomPerceiver();
const timings: string[] = [];

beforeAll(async () => {
  server = await startFixtureServer();
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
  await server.close();
  process.stdout.write(`perceive timings (ms):\n${timings.join("\n")}\n`);
});
beforeEach(async () => {
  page = await (await browser.newContext({ viewport: { width: 1000, height: 700 } })).newPage();
});

async function perceive(label: string): Promise<Candidate[]> {
  const t0 = performance.now();
  const cands = await perceiver.perceive(page, new AbortController().signal);
  timings.push(`  ${label}: ${(performance.now() - t0).toFixed(1)} (${cands.length} candidates)`);
  return cands;
}
const sig = (cands: Candidate[]): string[] => cands.map((c) => `${c.role}:${c.name}`);

/** Every locator resolves to exactly one element, the one tagged with the candidate id. */
async function expectLocatorsUnique(cands: Candidate[]): Promise<void> {
  for (const c of cands) {
    const loc = page.locator(c.locator);
    expect(await loc.count(), `${c.locator} count`).toBe(1);
    expect(await loc.getAttribute("data-desirepath-id")).toBe(c.id);
  }
}
const open = (name: string) => page.goto(`${server.baseUrl}/${name}`);

describe("login.html", () => {
  it("state A and B", async () => {
    await open("login.html");
    const a = await perceive("login A");
    expect(sig(a)).toEqual([
      "textbox:Email",
      "textbox:Password",
      "button:Sign in",
      "link:Forgot password?",
    ]);
    expect(a.map((c) => c.actions[0])).toEqual(["fill", "fill", "click", "click"]);
    expect(a.map((c) => c.id.split("-")[0])).toEqual(["c0", "c1", "c2", "c3"]);
    await expectLocatorsUnique(a);

    await page.getByRole("button", { name: "Sign in" }).click();
    expect(await page.getByRole("alert").textContent()).toContain("valid email");
    expect(sig(await perceive("login invalid"))).toEqual(sig(a));
    await page.getByRole("textbox", { name: "Email" }).fill("me@example.com");
    await page.getByRole("textbox", { name: "Password" }).fill("hunter2");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.locator("#dashboard-view").waitFor();
    const b = await perceive("login B");
    expect(sig(b)).toEqual(["button:Orders", "button:Account", "button:Log out"]);
    await expectLocatorsUnique(b);
  });
});

describe("login-modal.html", () => {
  it("excludes everything behind the modal, then restores it", async () => {
    await open("login-modal.html");
    const a = await perceive("modal A");
    expect(sig(a)).toEqual(["button:Accept all", "button:Reject"]);
    await expectLocatorsUnique(a);
    await page.getByRole("button", { name: "Accept all" }).click();
    const b = await perceive("modal B");
    expect(sig(b)).toEqual([
      "textbox:Email",
      "textbox:Password",
      "button:Sign in",
      "link:Forgot password?",
    ]);
    await page.getByRole("textbox", { name: "Email" }).fill("me@example.com");
    await page.getByRole("textbox", { name: "Password" }).fill("hunter2");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.locator("#dashboard-view").waitFor();
    expect(sig(await perceive("modal C"))).toEqual([
      "button:Orders",
      "button:Account",
      "button:Log out",
    ]);
  });
});

describe("form.html", () => {
  const fields = [
    "textbox:Name",
    "textbox:Email",
    "combobox:Topic",
    "textbox:Message",
    "checkbox:Subscribe to newsletter",
  ];
  it("empty: Submit disabled, hidden/offscreen/invisible excluded", async () => {
    await open("form.html");
    const a = await perceive("form A");
    expect(sig(a)).toEqual(fields);
    expect(a.find((c) => c.role === "combobox")?.actions).toEqual(["select"]);
    await expectLocatorsUnique(a);
    for (const excluded of ["Submit", "Promo code", "Invisible action", "Offscreen action"]) {
      expect(a.map((c) => c.name)).not.toContain(excluded);
    }
  });
  it("filled: Submit enabled", async () => {
    await open("form.html");
    await page.getByRole("textbox", { name: "Name" }).fill("Ada");
    await page.getByRole("textbox", { name: "Email" }).fill("a@b.c");
    await page.getByRole("textbox", { name: "Message" }).fill("hi");
    const b = await perceive("form B");
    expect(sig(b)).toEqual([...fields, "button:Submit"]);
    await expectLocatorsUnique(b);
  });
});

describe("a select with options that are not offered now", () => {
  it("lists them apart, without the empty prompt", async () => {
    await page.setContent(`<label>Size <select>
      <option value="" disabled selected>Choose</option><option>S</option>
      <option disabled>M (sold out)</option>
      <optgroup label="Kids" disabled><option>128</option></optgroup></select></label>`);
    const [size] = await perceive("sizes");
    expect(size?.options).toMatchObject({ offered: ["S"], unavailable: ["M (sold out)", "128"] });
  });
});

describe("list-filter.html", () => {
  const head = [
    "button:Cart (0)",
    "searchbox:Search products",
    "button:All",
    "button:Electronics",
    "button:Books",
    "button:Home",
  ];
  it("products view: 8 identical buttons disambiguated", async () => {
    await open("list-filter.html");
    const a = await perceive("list A");
    expect(sig(a)).toEqual([...head, ...Array<string>(8).fill("button:Add to cart")]);
    await expectLocatorsUnique(a);
    const adds = a.filter((c) => c.name === "Add to cart");
    expect(new Set(adds.map((c) => c.locator)).size).toBe(8);
    expect(a.map((c) => c.name)).not.toContain("Back to products");
  });
  it("tells identical buttons apart by their card text, only where names repeat", async () => {
    await open("list-filter.html");
    const a = await perceive("list context");
    const adds = a.filter((c) => c.name === "Add to cart");
    expect(adds[0]?.context).toBe("Wireless Mouse $25");
    expect(adds[7]?.context).toBe("Throw Blanket $40");
    expect(new Set(adds.map((c) => c.context)).size).toBe(8);
    expect(a.filter((c) => c.name !== "Add to cart").every((c) => c.context === undefined)).toBe(
      true,
    );
    expect(adds.every((c) => c.locator.includes(">> nth="))).toBe(true); // stored target stays positional
  });
  it("cuts a control's name out of its card only where it stands as words of its own", async () => {
    await page.setContent(`<button>Deposit</button>
      <form>Amount to be Deposited : <input type="number"><button>Deposit</button></form>
      <ul><li><label for="a">Pick</label><input id="a" type="checkbox"> Pickled beans</li>
      <li><input type="checkbox" aria-label="Pick"> Handpicked tea, Pick of the day</li></ul>
      <p>Learn CSS, HTML and more <a href="#css">CSS</a></p>`);
    const contexts = (await perceive("card words")).map((c) => c.context);
    expect(contexts).toEqual([
      undefined,
      undefined,
      "Amount to be Deposited :",
      "Pickled beans",
      "Handpicked tea, of the day",
      undefined,
    ]);
  });
  it("filters, add to cart and cart view", async () => {
    await open("list-filter.html");
    await page.getByRole("button", { name: "Books", exact: true }).click();
    const books = await perceive("list books");
    expect(books.filter((c) => c.name === "Add to cart")).toHaveLength(2);
    await expectLocatorsUnique(books);
    await page.locator(books.filter((c) => c.name === "Add to cart")[1]?.locator ?? "").click();
    await page.getByRole("button", { name: "Cart (1)" }).click();
    const cart = await perceive("list cart");
    expect(sig(cart)).toEqual(["button:Cart (1)", "button:Back to products"]);
    await expectLocatorsUnique(cart);
  });
});

describe("spa-tabs.html", () => {
  const tabs = ["button:Back", "tab:Home", "tab:Products", "tab:Account", "tab:Orders"];
  const extras: Record<string, string[]> = {
    Home: ["Get started", "Learn more"],
    Products: ["Add product", "Sort by price"],
    Account: ["Edit profile", "Change password"],
    Orders: ["Track order", "Reorder"],
  };
  it("each tab shows only its own buttons", async () => {
    await open("spa-tabs.html");
    for (const tab of ["Home", "Products", "Account", "Orders"]) {
      await page.getByRole("tab", { name: tab }).click();
      const cands = await perceive(`spa ${tab}`);
      expect(sig(cands)).toEqual([...tabs, ...(extras[tab] ?? []).map((n) => `button:${n}`)]);
      await expectLocatorsUnique(cands);
    }
  });
});

describe("misc", () => {
  it("handles quoted names, aria-label, below-the-fold (offered, flagged offscreen) and transparent elements", async () => {
    await page.setContent(`
      <button>Say "hi"</button>
      <button aria-label="Close dialog">x</button>
      <input placeholder="Find" />
      <div style="height:3000px"></div><button>Far below</button>
      <button style="opacity:0">Transparent</button>
      <button disabled>Nope</button>
      <button aria-disabled="true">Nope2</button>`);
    const c = await perceive("misc");
    expect(sig(c)).toEqual([
      'button:Say "hi"',
      "button:Close dialog",
      "textbox:Find",
      "button:Far below",
    ]);
    expect(c.map((x) => x.status?.offscreen === true)).toEqual([false, false, false, true]);
    await expectLocatorsUnique(c);
  });
  it("aborts", async () => {
    await page.setContent("<button>a</button>");
    const ac = new AbortController();
    ac.abort();
    await expect(perceiver.perceive(page, ac.signal)).rejects.toMatchObject({ code: "ABORTED" });
  });
});
