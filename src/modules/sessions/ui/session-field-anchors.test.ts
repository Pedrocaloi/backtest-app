import { describe, expect, it } from "vitest";
import { sessionAnchors } from "./session-field-anchors";

describe("sessionAnchors", () => {
  it("returns the field then its section", () => {
    expect(sessionAnchors("name", "general")).toEqual(["s-name", "sec-general"]);
    expect(sessionAnchors("forward.endedOn", "forward")).toEqual(["f-to", "sec-forward"]);
    expect(sessionAnchors("propRules.maxTrailingDrawdown", "prop")).toEqual(["p-dd", "sec-prop"]);
  });
  it("maps list items to the list input and unknown paths to the section", () => {
    expect(sessionAnchors("checklist.2", "rules")).toEqual(["s-checklist", "sec-rules"]);
    expect(sessionAnchors("somethingElse", "other")).toEqual(["sec-other"]);
  });
});
