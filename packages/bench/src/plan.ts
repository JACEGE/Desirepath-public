import type { SystemId } from "./store/record.js";
import type { Task } from "./tasks/index.js";

export type Block = { task: Task; system: SystemId; rep: number; runs: readonly (1 | 2)[] };

const BLOCKS: readonly { system: SystemId; runs: readonly (1 | 2)[] }[] = [
  { system: "desirepath", runs: [1, 2] },
  { system: "stagehand", runs: [1] },
  { system: "stagehand-cache", runs: [1, 2] },
  { system: "stagehand-v4", runs: [1] },
  { system: "stagehand-v4-tuned", runs: [1] },
];

/**
 * Execution order: repetition by repetition, task by task; the systems run back to back, with
 * the starting system rotating (so slow network periods hit all systems alike). A cold/warm pair
 * stays together, warm right after cold.
 */
export function planBlocks(args: {
  tasks: readonly Task[];
  reps: number;
  systems: readonly SystemId[];
}): Block[] {
  const out: Block[] = [];
  for (let rep = 1; rep <= args.reps; rep++) {
    args.tasks.forEach((task, ti) => {
      const offset = (rep + ti) % BLOCKS.length;
      const rotated = [...BLOCKS.slice(offset), ...BLOCKS.slice(0, offset)];
      for (const b of rotated) {
        if (args.systems.includes(b.system)) out.push({ task, rep, ...b });
      }
    });
  }
  return out;
}
