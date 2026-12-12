import { chromium } from "playwright";
import { expect, it } from "vitest";
import { TASKS } from "./tasks/index.js";
import { HOLDOUT } from "./tasks/holdout.js";
import { startLocalServers } from "./tasks/localServer.js";
import { LIMITS } from "./runners/types.js";
import { SOLUTIONS } from "./verify/solutions.js";

// `pnpm bench:verify`: validates every checker on the real sites by script, no agent and no API key involved.
// Untouched start page -> must fail; solution minus its last step -> must fail; full solution -> must pass.
const ids = process.env["BENCH_TASKS"]?.split(",");

it.skipIf(process.env["DESIREPATH_BENCH_VERIFY"] !== "1")(
  "checkers pass on scripted solutions and fail without them",
  async () => {
    const servers = await startLocalServers({ local: 0, frame: 0 });
    const browser = await chromium.launch();
    const lines: string[] = [];
    try {
      for (const s of SOLUTIONS.filter((x) => !ids || ids.includes(x.taskId))) {
        const task = [...TASKS, ...HOLDOUT].find((t) => t.id === s.taskId);
        if (!task) throw new Error(`no task ${s.taskId}`);
        const fresh = async () => {
          const page = await (await browser.newContext({ viewport: LIMITS.viewport })).newPage();
          page.setDefaultTimeout(15_000);
          await page.goto(task.startUrl(servers), { waitUntil: "load" });
          await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
          return page;
        };
        const untouched = await fresh();
        const a = await task.check(untouched);
        const partial = await fresh();
        await s.partial(partial);
        const b = await task.check(partial);
        await s.finish(partial);
        const c = await task.check(partial);
        lines.push(
          `${s.taskId}: untouched=${a.ok ? "PASS" : "fail"} partial=${b.ok ? "PASS" : "fail"} full=${c.ok ? "pass" : "FAIL"} (${c.detail})`,
        );
        process.stdout.write(`${lines.at(-1)}\n`);
        expect({ id: s.taskId, untouched: a.ok, partial: b.ok, full: c.ok }).toEqual({
          id: s.taskId,
          untouched: false,
          partial: false,
          full: true,
        });
      }
    } finally {
      await browser.close();
      await servers.close();
    }
  },
  600_000,
);
