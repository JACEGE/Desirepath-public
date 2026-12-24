import { requestPatch } from "../../meter/installFetch.js";

export const executed: { options?: unknown; patch?: typeof requestPatch.anthropic } = {};

export class Stagehand {
  async init(): Promise<void> {}
  async close(): Promise<void> {}

  agent() {
    return {
      execute: async (options: unknown) => {
        executed.options = options;
        executed.patch = requestPatch.anthropic;
        return { success: true, completed: true, actions: [], message: "" };
      },
    };
  }
}
