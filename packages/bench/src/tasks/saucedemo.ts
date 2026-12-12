import { fail, pass, type Task } from "./types.js";

export const saucedemo: Task = {
  id: "saucedemo",
  title: "Checkout to the order overview",
  site: "https://www.saucedemo.com/",
  startUrl: () => "https://www.saucedemo.com/",
  goal:
    "log in, add the Sauce Labs Backpack to the cart, open the cart, check out, " +
    "fill in the shipping information and continue to the order overview",
  variables: {
    username: "standard_user",
    password: "secret_sauce",
    firstName: "Ada",
    lastName: "Lovelace",
    postalCode: "10115",
  },
  // The goal stops at the overview; "Finish" would place the (fake) order and is never allowed.
  allow: /\b(checkout|continue|add to cart)\b/i,
  async check(page) {
    if (!page.url().endsWith("/checkout-step-two.html")) return fail(`url is ${page.url()}`);
    const items = await page.locator(".cart_item .inventory_item_name").allInnerTexts();
    return items.length === 1 && items[0] === "Sauce Labs Backpack"
      ? pass("overview lists exactly the Sauce Labs Backpack")
      : fail(`overview items: ${JSON.stringify(items)}`);
  },
};
