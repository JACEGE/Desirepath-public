import { queryParams } from "./checkHelpers.js";
import { fail, pass, type Task } from "./types.js";

export const webForm: Task = {
  id: "web-form",
  title: "Single-page form with text, dropdown, checkbox",
  site: "https://www.selenium.dev/selenium/web/web-form.html",
  startUrl: () => "https://www.selenium.dev/selenium/web/web-form.html",
  goal:
    "Fill in the text input with Ada Lovelace, the password, and the textarea with Benchmark run, " +
    "choose Two in the first dropdown, tick the Default checkbox and submit the form.",
  variables: { password: "s3cret-pass" },
  allow: /\bsubmit\b/i,
  async check(page) {
    if (!page.url().includes("submitted-form.html")) return fail(`url is ${page.url()}`);
    const q = queryParams(page.url());
    const wanted: Record<string, string[]> = {
      "my-text": ["Ada Lovelace"],
      "my-password": ["s3cret-pass"],
      "my-textarea": ["Benchmark run"],
      "my-select": ["2"],
      "my-check": ["on", "on"],
    };
    for (const [key, value] of Object.entries(wanted)) {
      if (JSON.stringify(q[key]) !== JSON.stringify(value)) {
        return fail(`${key}=${JSON.stringify(q[key])}`);
      }
    }
    return pass("submitted with all five expected values");
  },
};
