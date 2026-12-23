import { describe, expect, it } from "vitest";
import { planBlocks } from "./plan.js";
import { HOLDOUT } from "./tasks/holdout.js";
import { TASKS } from "./tasks/index.js";

describe("planBlocks", () => {
  const tasks = TASKS.slice(0, 2);
  it("keeps cold and warm together and covers every system once per task and rep", () => {
    const blocks = planBlocks({
      tasks,
      reps: 2,
      systems: ["desirepath", "stagehand", "stagehand-cache"],
    });
    expect(blocks).toHaveLength(2 * 2 * 3);
    expect(blocks.find((b) => b.system === "stagehand")?.runs).toEqual([1]);
    expect(blocks.find((b) => b.system === "desirepath")?.runs).toEqual([1, 2]);
  });
  it("rotates which system goes first", () => {
    const firsts = planBlocks({
      tasks,
      reps: 3,
      systems: ["desirepath", "stagehand", "stagehand-cache"],
    })
      .filter((_, i) => i % 3 === 0)
      .map((b) => b.system);
    expect(new Set(firsts).size).toBe(3);
  });
  it("runs Stagehand v4 cold only", () => {
    const blocks = planBlocks({ tasks, reps: 1, systems: ["stagehand-v4"] });
    expect(blocks.map((b) => b.runs)).toEqual([[1], [1]]);
  });

  it("honours the system filter", () => {
    const blocks = planBlocks({ tasks, reps: 1, systems: ["stagehand"] });
    expect(blocks.map((b) => b.system)).toEqual(["stagehand", "stagehand"]);
  });

  it("keeps the hold-out tasks out of the default selection", () => {
    const ids = new Set(TASKS.map((t) => t.id));
    expect(HOLDOUT).toHaveLength(4);
    for (const h of HOLDOUT) expect(ids.has(h.id)).toBe(false);
  });
});
