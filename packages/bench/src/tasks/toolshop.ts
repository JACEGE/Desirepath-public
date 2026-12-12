import { fail, pass, type Task } from "./types.js";

export const toolshop: Task = {
  id: "toolshop",
  title: "Demo shop: search, product page, cart",
  site: "https://practicesoftwaretesting.com/",
  startUrl: () => "https://practicesoftwaretesting.com/",
  goal: "Search for 'Thor Hammer', open the Thor Hammer product page, add it to the cart and open the cart.",
  variables: {},
  allow: /\b(search|cart)\b/i,
  async check(page) {
    if (!page.url().includes("/checkout")) return fail(`url is ${page.url()}`);
    await page
      .locator("[data-test=product-title]")
      .first()
      .waitFor({ timeout: 8000 })
      .catch(() => {});
    const titles = await page.locator("[data-test=product-title]").allInnerTexts();
    const names = titles.map((t) => t.trim());
    return names.length === 1 && names[0] === "Thor Hammer"
      ? pass("cart holds exactly one Thor Hammer")
      : fail(`cart: ${JSON.stringify(names)}`);
  },
};
