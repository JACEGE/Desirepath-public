import { isSortedAscending, parseMoney } from "./checkHelpers.js";
import { fail, pass, type Task } from "./types.js";

export const tables: Task = {
  id: "tables",
  title: "Sort a table by a column",
  site: "https://the-internet.herokuapp.com/tables",
  startUrl: () => "https://the-internet.herokuapp.com/",
  goal: "open the Sortable Data Tables page and sort the first table by Due, lowest amount first",
  variables: {},
  allow: /(?!)/, // nothing is irreversible here: no click is ever allowed
  async check(page) {
    if (!page.url().endsWith("/tables")) return fail(`url is ${page.url()}`);
    const cells = await page.locator("#table1 tbody tr td:nth-child(4)").allInnerTexts();
    const dues = cells.map(parseMoney);
    return isSortedAscending(dues)
      ? pass(`table 1 due column ascending: ${dues.join(", ")}`)
      : fail(`due column: ${dues.join(", ")}`);
  },
};
