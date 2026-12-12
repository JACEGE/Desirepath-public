import { fail, pass, type Task } from "./types.js";

export const login: Task = {
  id: "login",
  title: "Form authentication",
  site: "https://the-internet.herokuapp.com/login",
  startUrl: () => "https://the-internet.herokuapp.com/",
  goal: "open the Form Authentication page and log in",
  variables: { username: "tomsmith", password: "SuperSecretPassword!" },
  allow: /\blogin\b/i,
  async check(page) {
    if (!page.url().endsWith("/secure")) return fail(`url is ${page.url()}`);
    const flash = (
      await page
        .locator("#flash")
        .innerText()
        .catch(() => "")
    ).trim();
    return flash.includes("You logged into a secure area!")
      ? pass("secure area reached")
      : fail(`flash: ${JSON.stringify(flash)}`);
  },
};
