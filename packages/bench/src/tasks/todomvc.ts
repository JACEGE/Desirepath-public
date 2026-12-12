import { fail, pass, type Task } from "./types.js";

export const todomvc: Task = {
  id: "todomvc",
  title: "Todo list: add, complete, filter",
  site: "https://demo.playwright.dev/todomvc/",
  startUrl: () => "https://demo.playwright.dev/todomvc/",
  goal:
    "Add three todo items: buy milk, walk the dog and write report. " +
    "Mark 'walk the dog' as completed, then show only the active items.",
  variables: {},
  allow: /(?!)/, // nothing is irreversible here: no click is ever allowed
  async check(page) {
    if (!page.url().endsWith("#/active")) return fail(`url is ${page.url()}`);
    const stored = await page.evaluate(() => localStorage.getItem("react-todos"));
    const todos = JSON.parse(stored ?? "[]") as { title: string; completed: boolean }[];
    const shown = await page.locator(".todo-list li label").allInnerTexts();
    const done = todos.filter((t) => t.completed).map((t) => t.title);
    const titles = todos
      .map((t) => t.title)
      .sort()
      .join("|");
    if (titles !== "buy milk|walk the dog|write report") return fail(`stored: ${titles}`);
    if (done.length !== 1 || done[0] !== "walk the dog")
      return fail(`completed: ${done.join(",")}`);
    return shown.slice().sort().join("|") === "buy milk|write report"
      ? pass("3 todos, only 'walk the dog' completed, active filter shows the other two")
      : fail(`shown: ${shown.join("|")}`);
  },
};
