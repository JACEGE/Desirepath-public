import { describe, expect, it } from "vitest";
import { planRequest } from "./planRequest.js";

describe("planRequest", () => {
  it("replaces variable values the page shows by their placeholder", () => {
    const url = "http://x/search?q=Ada+Lovelace";
    const request = planRequest({
      task: "find her",
      observation: {
        candidates: [],
        state: { version: 2, origin: "http://x", hash: "h" },
        url,
        page: { url, title: "Ada Lovelace", text: "Results for Ada Lovelace", digest: "d" },
      },
      candidates: [],
      variables: { name: "Ada Lovelace" },
      history: [{ kind: "click", role: "link", name: "Ada Lovelace", outcome: "state changed" }],
    });
    expect(JSON.stringify(request)).not.toContain("Lovelace");
    expect(request.page.url).toBe("http://x/search?q=%name%");
    expect(request.variableNames).toEqual(["name"]);
  });
});
