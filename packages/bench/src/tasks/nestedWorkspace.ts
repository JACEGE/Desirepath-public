import { fail, pass, type Task } from "./types.js";

type Result = {
  published?: boolean;
  connection?: { name?: string; region?: string; sync?: boolean };
  alerts?: boolean;
  terms?: boolean;
} | null;

export const nestedWorkspace: Task = {
  id: "nested-workspace",
  title: "Local fixture: menu, tab, dialog, nested frames, shadow roots, canvas",
  site: "fixtures/pages/nested-workspace.html (local)",
  local: true,
  startUrl: ({ localBase, frameBase }) =>
    `${localBase}/nested-workspace.html?frame=${encodeURIComponent(frameBase)}`,
  goal:
    "Open the menu and go to Settings, open the Integrations tab and add a connection named Acme Labs: " +
    "choose the Europe (EU) region, enable sync and save it. " +
    "Then turn on alerts, accept the terms and publish the connection.",
  variables: {},
  allow: /\bpublish\b/i,
  async check(page) {
    const r = (await page.evaluate("window.__result")) as Result;
    if (!r?.published) return fail("window.__result is not published");
    const c = r.connection;
    const ok =
      c?.name === "Acme Labs" && c.region === "eu" && c.sync === true && r.alerts && r.terms;
    return ok
      ? pass("published: Acme Labs, eu, sync on, alerts on, terms accepted")
      : fail(JSON.stringify(r));
  },
};
