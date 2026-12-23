import { describe, expect, it } from "vitest";
import { planRequest } from "./planRequest.js";

describe("planRequest", () => {
  it("says where the planner is, also when the page could not be read, and which variables exist", () => {
    const url = "http://x/search?q=1";
    const request = planRequest({
      task: "find her",
      observation: { candidates: [], state: { version: 2, origin: "http://x", hash: "h" }, url },
      candidates: [],
      variables: { name: "Ada Lovelace" },
      history: [],
    });
    expect(request).toMatchObject({ task: "find her", page: { url }, variableNames: ["name"] });
    expect(JSON.stringify(request)).not.toContain("Lovelace");
  });
});
