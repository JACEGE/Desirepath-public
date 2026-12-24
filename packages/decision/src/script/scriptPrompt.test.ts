import { describe, expect, it } from "vitest";
import type { ScriptRequest } from "@desirepath/core";
import { scriptSystem, scriptUserText } from "./scriptPrompt.js";

const request = (variableNames: string[]): ScriptRequest => ({
  task: "Order a mug",
  trouble: "stuck",
  url: "http://x/",
  outline: "- button",
  variableNames,
  history: [],
  attempts: [],
});
const prompt = (names: string[]) => `${scriptSystem(names)}\n${scriptUserText(request(names))}`;

describe("script prompt", () => {
  it("speaks of variables only when there are any, and then by name", () => {
    expect(prompt(["mail", "pin"])).toContain(".fill($mail)");
    expect(prompt(["mail", "pin"])).toContain("Variables: $mail, $pin\n");
    expect(prompt([])).not.toMatch(/\$[a-z]|Variables:/i);
  });
});
